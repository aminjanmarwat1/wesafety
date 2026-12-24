<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Cookie;
use App\Helpers\Str;
use App\Helpers\Validator;
use App\Models\LoginAttempt;
use App\Models\Session;
use App\Models\User;

/**
 * One sign-in (Phase 1.3.1). Every mode below uses the same password check, throttling, account
 * checks, two-factor verification and session creation; only the portal rule differs, and the portal
 * itself is decided from data (the account's `roles.portal`, see PortalAccess):
 *
 *   - 'common' / 'admin' — POST /api/auth/login {entry}. One request for every role: the server picks
 *                          the portal from the role and the entry ('common' = /login, 'admin' = the
 *                          private Super Admin page) decides which portals that page may open.
 *   - 'legacy'           — POST /api/auth/login without `entry` (older clients): exactly the previous
 *                          shared sign-in — the Super Admin gets the same answer as a wrong password.
 *   - 'super_admin'      — POST /api/auth/admin-login (older clients): the Super Admin only, as before.
 */
final class AuthService
{
    private const GENERIC = 'Invalid email or password.';

    /** Sign-in modes accepted by login(). */
    public const MODES = ['common', 'admin', 'legacy', 'super_admin'];

    /** @return array{user: array<string, mixed>, csrfToken: string} */
    public static function login(Request $request, string $mode): array
    {
        if (!in_array($mode, self::MODES, true)) {
            throw new \InvalidArgumentException('Unknown sign-in mode.');
        }
        // Attempts are recorded against the page used ('super_admin' = the private Super Admin page).
        $portal = in_array($mode, ['admin', 'super_admin'], true) ? 'super_admin' : 'common';
        $email = mb_strtolower($request->str('email'));
        $password = $request->text('password');
        $remember = (bool) $request->input('rememberMe', false);

        $errors = [];
        if ($email === '') {
            $errors['email'] = 'Enter your email address.';
        } elseif (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $errors['email'] = 'Enter a valid email address.';
        }
        if ($password === '') {
            $errors['password'] = 'Enter your password.';
        }
        if ($errors) {
            throw HttpException::validation($errors);
        }

        self::throttle($email, $request->ip());

        $user = User::findForLogin($email);
        // Verify against a dummy hash for unknown emails so response time doesn't reveal accounts.
        $hash = $user['password_hash'] ?? '$2y$10$LLS1vRh8e6TBuC.h4bb.wu7y1m8WrDDVC9b8cyRaCWMLvol9gZUGS';
        $valid = password_verify($password, (string) $hash) && $user !== null;

        $fail = static function (int $status, string $message, ?string $code = null) use ($email, $request, $portal, $user): never {
            LoginAttempt::record($email, $request->ip(), $portal, false);
            if ($user) {
                ActivityLogger::log($request, 'auth.login_failed', 'Failed sign-in attempt', (int) $user['id'], ['portal' => $portal], (int) $user['id']);
            }
            throw new HttpException($status, $message, null, $code ?? ($status === 401 ? 'invalid_credentials' : 'forbidden'));
        };

        if (!$valid) {
            $fail(401, self::GENERIC);
        }

        // Which portal this account opens is decided from data (its role's portal), never from the request.
        $denied = self::portalDenial($user, $mode);
        if ($denied !== null) {
            $fail(...$denied);
        }

        self::assertCanSignIn($user, $fail);

        // The user lock is also used by MFA enrollment. A password-only login cannot race
        // enrollment into creating a new session after enrollment revoked the old sessions.
        $session = DB::transaction(static function () use ($request,$user,$email,$password,$portal,$mode,$remember): array {
            DB::first('SELECT id FROM users WHERE id=? FOR UPDATE',[(int)$user['id']]);
            self::throttle($email,$request->ip());
            $fresh = User::findForVerification((int)$user['id']);
            if (!$fresh || !password_verify($password,$fresh['password_hash'])) return ['failure'=>new HttpException(401,self::GENERIC,null,'invalid_credentials')];
            // The role may have changed since the first check: decide the portal again under the lock.
            $deniedNow = self::portalDenial($fresh, $mode);
            if ($deniedNow !== null) return ['failure'=>new HttpException($deniedNow[0],$deniedNow[1],null,$deniedNow[2])];
            try {
                self::assertCanSignIn($fresh,static function (int $status,string $message,?string $code=null): never { throw new HttpException($status,$message,null,$code); });
            } catch (HttpException $error) { return ['failure'=>$error]; }
            $usedRecovery = false;
            if (!MfaService::verifyLocked((int)$fresh['id'],$request->str('secondFactor'),$usedRecovery)) {
                LoginAttempt::record($email,$request->ip(),$portal,false);
                ActivityLogger::log($request,'auth.mfa_verification_failed','Failed sign-in second-factor verification',(int)$fresh['id'],['portal'=>$portal],(int)$fresh['id']);
                return ['mfaRejected'=>true];
            }
            if ($usedRecovery) ActivityLogger::log($request,'auth.mfa_recovery_used','Used a single-use recovery code to sign in',(int)$fresh['id'],['portal'=>$portal],(int)$fresh['id']);
            if (password_needs_rehash($fresh['password_hash'],PASSWORD_DEFAULT)) User::updatePassword((int)$fresh['id'],password_hash($password,PASSWORD_DEFAULT),(bool)$fresh['must_change_password']);
            if ($fresh['status'] === 'pending') User::setStatus((int)$fresh['id'],'active');
            // The Super Admin portal gets the elevated 'super_admin' session; every other portal 'common'.
            $sessionType = PortalAccess::sessionType((string) PortalAccess::forUser($fresh));
            LoginAttempt::record($email,$request->ip(),$sessionType,true);
            return self::startSession($request,$fresh,$sessionType,$remember);
        });
        if (isset($session['failure'])) $fail($session['failure']->status,$session['failure']->getMessage(),$session['failure']->errorCode);
        if (isset($session['mfaRejected'])) throw new HttpException(401,'The code was not accepted. Use a current authenticator code or an unused recovery code.',null,'mfa_invalid');
        // A learner who arrived through a referral link and has no referral yet is attributed now.
        if ($session['user']['role'] === 'student') {
            try {
                ReferralService::attachOnLogin($request, User::findById((int)$user['id']));
            } catch (\Throwable) {
                // Attribution must never block signing in.
            }
        }
        return $session;
    }

    /**
     * Learner self-registration (/student/register). Creates a student account and signs it in.
     * @return array{user: array<string, mixed>, csrfToken: string}
     */
    public static function registerStudent(Request $request): array
    {
        MaintenanceMode::publicBusiness();
        // Super Admin → Settings → Registration. Staff-created learners aren't affected.
        if (!Config::get('app.registration.learner', true)) {
            throw new HttpException(403, 'Creating an account online is unavailable right now. Please contact TST to enrol.', null, 'registration_closed');
        }
        $first = preg_replace('/\s+/', ' ', $request->str('firstName')) ?? '';
        $last = preg_replace('/\s+/', ' ', $request->str('lastName')) ?? '';
        $email = mb_strtolower($request->str('email'));
        $phone = $request->str('phone');
        $password = $request->text('password');
        $referral = strtoupper($request->str('referralCode'));

        $errors = array_filter([
            'firstName' => $first === '' ? 'First name is required.' : (mb_strlen($first) > 40 ? 'Keep it under 40 characters.' : null),
            'lastName' => $last === '' ? 'Last name is required.' : (mb_strlen($last) > 40 ? 'Keep it under 40 characters.' : null),
            'email' => Validator::email($email),
            'phone' => Validator::phone($phone),
            'password' => $password === '' ? 'Password is required.' : Validator::password($password),
        ]);
        if (!isset($errors['email']) && User::emailOwner($email)) {
            $errors['email'] = 'An account with this email already exists.';
        }
        if ($referral !== '' && !preg_match('/^[A-Z0-9][A-Z0-9-]{2,39}$/', $referral)) {
            $referral = '';
        }
        if ($errors) {
            throw HttpException::validation($errors, $errors['email'] ?? 'Please correct the highlighted fields.');
        }

        self::signupThrottle($request);

        $id = DB::transaction(function () use ($first, $last, $email, $phone, $password, $referral, $request): int {
            DB::query(
                "INSERT INTO users (uuid, full_name, email, phone, password_hash, role_id, status)
                 VALUES (?, ?, ?, ?, ?, (SELECT id FROM roles WHERE slug = 'student'), 'active')",
                [Str::uuid(), "{$first} {$last}", $email, $phone, password_hash($password, PASSWORD_DEFAULT)],
            );
            $id = DB::lastId();
            DB::query(
                "INSERT INTO students (user_id, student_code, first_name, last_name, full_name, email, phone, country, source)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 'Pakistan', ?)",
                [$id, StudentService::nextCode(), $first, $last, "{$first} {$last}", $email, $phone, $referral !== '' ? 'referral' : 'direct'],
            );
            $studentId = DB::lastId();
            LoyaltyService::openAccount($id);
            LoyaltyService::welcome($request, $id);
            // The code on the form and the referral-link cookie are both resolved server-side.
            $attribution = ReferralService::attachOnRegistration($request, $id, $studentId, $referral);
            if ($attribution['affiliateReferral']) {
                DB::query("UPDATE students SET source = 'affiliate' WHERE id = ?", [$studentId]);
            }
            ActivityLogger::log($request, 'auth.registered', 'Created a learner account', null, [
                'referralCode' => $referral ?: null,
                'affiliateReferral' => $attribution['affiliateReferral'],
            ], $id);
            return $id;
        });

        return self::startSession($request, User::findById($id), 'common', false);
    }

    /**
     * Change the signed-in user's own password (also completes a forced change after an
     * administrator reset). Other sessions are signed out; this one stays valid.
     * @return array<string, mixed> the refreshed user
     */
    public static function changePassword(Request $request): array
    {
        $current = $request->text('currentPassword');
        $next = $request->text('newPassword');
        $confirm = $request->text('confirmPassword');
        $user = $request->user;
        $userId = (int) $user['id'];
        $forced = (bool) $user['must_change_password'];

        // Validate the new password first, so a typo there doesn't count as a wrong current password.
        $errors = array_filter([
            'current' => $current === '' ? 'Enter your current password.' : null,
            'next' => Validator::password($next, 'Enter a new password.'),
            'confirm' => $confirm === '' ? 'Confirm your new password.' : ($confirm !== $next ? "The passwords don't match." : null),
        ]);
        if ($errors) {
            throw HttpException::validation($errors);
        }

        self::assertCurrentPassword($request, $current, $forced ? 'temporary' : 'current');
        if (hash_equals($current, $next)) {
            throw HttpException::validation(['next' => "Choose a password you haven't used here before."]);
        }

        $others = (int) DB::value(
            'SELECT COUNT(*) FROM user_sessions WHERE user_id = ? AND id <> ? AND revoked_at IS NULL AND expires_at > ?',
            [$userId, (int) $request->session['id'], DB::now()],
        );
        DB::transaction(function () use ($request, $userId, $next, $forced, $others): void {
            User::updatePassword($userId, password_hash($next, PASSWORD_DEFAULT), false);
            DB::query(
                'UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND id <> ? AND revoked_at IS NULL',
                [DB::now(), $userId, (int) $request->session['id']],
            );
            ActivityLogger::log(
                $request,
                $forced ? 'auth.password_change_forced' : 'auth.password_changed',
                $forced ? 'Forced password change completed' : 'Password changed',
                null,
                ['otherSessionsSignedOut' => $others],
            );
        });

        return self::present(User::findById($userId), $request->session);
    }

    /** Re-confirms the signed-in user's password before a sensitive action (e.g. turning off 2FA). */
    public static function verifyPassword(Request $request): void
    {
        $password = $request->text('password');
        if ($password === '') {
            throw HttpException::validation(['password' => 'Enter your password.']);
        }
        self::assertCurrentPassword($request, $password, 'current', 'password');
    }

    /** Existing account/IP throttle, also checked under the MFA user lock. */
    public static function throttleVerification(Request $request): void
    {
        self::throttle((string)$request->user['email'],$request->ip());
    }

    /**
     * Checks the signed-in user's password, sharing the sign-in rate limit so it can't be
     * used to guess passwords. Failures are logged (never the password itself).
     */
    private static function assertCurrentPassword(Request $request, string $password, string $label, string $field = 'current'): void
    {
        $user = $request->user;
        $email = (string) $user['email'];
        $t = Config::get('app.login_throttle');
        if (LoginAttempt::recentFailuresForEmail($email, (int) $t['window_minutes']) >= (int) $t['max_per_email']) {
            $retry = LoginAttempt::retryAfter('email', $email, (int) $t['window_minutes']);
            throw new HttpException(429, sprintf(
                'Too many incorrect attempts. Try again in %d minute%s.',
                (int) ceil($retry / 60),
                $retry > 60 ? 's' : '',
            ), null, 'too_many_attempts', ['Retry-After' => (string) $retry]);
        }
        $hash = (string) DB::value('SELECT password_hash FROM users WHERE id = ?', [(int) $user['id']]);
        if (!password_verify($password, $hash)) {
            LoginAttempt::record($email, $request->ip(), 'common', false);
            ActivityLogger::log($request, 'auth.password_check_failed', 'Incorrect password entered');
            throw HttpException::validation([$field => "That's not your {$label} password."]);
        }
    }

    /** @return array{user: array<string, mixed>, csrfToken: string} */
    private static function startSession(Request $request, array $user, string $portal, bool $remember): array
    {
        // One session per browser: end whichever one this browser had before.
        $old = $request->cookie((string) Config::get('app.session.cookie'));
        if ($old && preg_match('/^[a-f0-9]{64}$/', $old)) {
            Session::revokeByHash(hash('sha256', $old));
        }

        $token = Str::token();
        $csrf = Str::token();
        $lifetime = $remember
            ? (int) Config::get('app.session.remember_days') * 86400
            : (int) Config::get('app.session.lifetime_minutes') * 60;
        $expires = time() + $lifetime;
        $sessionId = Session::create(
            (int) $user['id'],
            hash('sha256', $token),
            hash('sha256', $csrf),
            $portal,
            $remember,
            gmdate('Y-m-d H:i:s', $expires),
            $request->ip(),
            $request->userAgent(),
        );
        Cookie::setSession($token, $csrf, $remember ? $expires : null);

        User::recordLogin((int) $user['id']);
        ActivityLogger::log($request, 'auth.login', 'Signed in · ' . Str::describeAgent($request->userAgent()), null, [
            'portal' => $portal,
            'device' => Str::describeAgent($request->userAgent()),
        ], (int) $user['id']);

        if (random_int(1, 50) === 1) {
            Session::prune();
        }

        $fresh = User::findById((int) $user['id']);
        $session = DB::first('SELECT * FROM user_sessions WHERE id = ?', [$sessionId]);
        return ['user' => self::present($fresh, $session), 'csrfToken' => $csrf];
    }

    public static function logout(Request $request): void
    {
        if ($request->session) {
            Session::revoke((int) $request->session['id']);
            ActivityLogger::log($request, 'auth.logout', 'Signed out');
        }
        Cookie::clearSession();
    }

    /**
     * Whether this account may be signed in through this mode. Decided from data — the portal of the
     * account's role (PortalAccess) and the entry's allowed portals (config portals.entries) — never
     * from anything the request claims about the user.
     * @param array<string, mixed> $user
     * @return array{0: int, 1: string, 2: string}|null [status, message, code] when refused
     */
    private static function portalDenial(array $user, string $mode): ?array
    {
        $portal = PortalAccess::forUser($user);
        $noPortal = [403, "There's no portal for the {$user['role_name']} role yet. Contact your administrator.", 'no_portal'];
        $superAdminOnly = [403, 'This sign-in is for the Super Admin only. Use the main sign-in page.', 'wrong_portal'];
        // A page that doesn't serve the Super Admin answers exactly as for a wrong password.
        $hideSuperAdmin = [401, self::GENERIC, 'invalid_credentials'];
        $denial = match ($mode) {
            'super_admin' => $portal === PortalAccess::SUPER_ADMIN ? null : $superAdminOnly,
            'legacy' => $portal === PortalAccess::SUPER_ADMIN ? $hideSuperAdmin : ($portal === null ? $noPortal : null),
            default => match (true) {
                $portal === null => $noPortal,
                PortalAccess::entryAllows($mode, $portal) => null,
                $portal === PortalAccess::SUPER_ADMIN => $hideSuperAdmin,
                $mode === 'admin' => $superAdminOnly,
                default => [403, 'This account signs in on the administrator sign-in page.', 'wrong_portal'],
            },
        };
        if ($denial !== null) {
            return $denial;
        }
        // Stage 1.3.3: the application behind the portal must be open to this user (deny by default).
        $applications = ApplicationAccess::resolve($user);
        return $applications['portalAllowed'] ? null : [403, ApplicationAccess::deniedMessage($applications), 'application_access_denied'];
    }

    /** @param callable(int, string, ?string): never $fail */
    private static function assertCanSignIn(array $user, callable $fail): void
    {
        if ($user['role_slug'] === 'affiliate') {
            $status = DB::value('SELECT status FROM affiliates WHERE user_id = ?', [$user['id']]);
            if ($status === 'rejected') {
                $fail(403, "Your affiliate application wasn't approved. Contact support if you have questions.", 'account_rejected');
            }
            if ($status === 'inactive') {
                $fail(403, 'Your affiliate account has been deactivated. Contact TST support.', 'account_inactive');
            }
            if ($status === 'pending' || $user['status'] === 'pending') {
                $fail(403, "Your affiliate application is still under review. We'll email you once it's approved.", 'account_pending');
            }
        }
        if ($user['role_slug'] === 'student' && $user['status'] === 'pending') {
            $fail(403, 'Your learner account is awaiting activation. Contact TST support.', 'account_pending');
        }
        if ($user['status'] === 'inactive' || $user['status'] === 'suspended') {
            $fail(403, 'Your account has been deactivated. Contact your administrator.', 'account_inactive');
        }
    }

    /**
     * Public sign-ups (learner and affiliate): they share the per-IP failure limit with sign-ins,
     * and one network can only open so many accounts an hour (stops scripted mass sign-ups).
     */
    public static function signupThrottle(Request $request): void
    {
        $t = Config::get('app.login_throttle');
        $ip = $request->ip();
        if (LoginAttempt::recentFailuresForIp($ip, (int) $t['window_minutes']) >= (int) $t['max_per_ip']
            || LoginAttempt::recentSignupsForIp($ip) >= max(1, (int) ($t['signups_per_ip_hour'] ?? 20))) {
            throw new HttpException(429, 'Too many attempts from this network. Try again later.', null, 'too_many_attempts');
        }
    }

    private static function throttle(string $email, string $ip): void
    {
        $t = Config::get('app.login_throttle');
        $window = (int) $t['window_minutes'];
        if (LoginAttempt::recentFailuresForEmail($email, $window) >= (int) $t['max_per_email']) {
            $retry = LoginAttempt::retryAfter('email', $email, $window);
            throw new HttpException(429, sprintf(
                'Too many failed sign-in attempts. Try again in %d minute%s.',
                (int) ceil($retry / 60),
                $retry > 60 ? 's' : '',
            ), null, 'too_many_attempts', ['Retry-After' => (string) $retry]);
        }
        if (LoginAttempt::recentFailuresForIp($ip, $window) >= (int) $t['max_per_ip']) {
            $retry = LoginAttempt::retryAfter('ip_address', $ip, $window);
            throw new HttpException(429, 'Too many sign-in attempts from this network. Try again later.', null, 'too_many_attempts', [
                'Retry-After' => (string) $retry,
            ]);
        }
    }

    /**
     * What React receives about the signed-in user. Never includes the password hash.
     * @return array<string, mixed>
     */
    public static function present(array $user, ?array $session): array
    {
        $profile = [
            'username' => $user['username'],
            'phone' => $user['phone'],
            'photo' => TeamService::photoUrl($user),
            'jobTitle' => $user['job_title'],
            'department' => $user['department_name'],
            'city' => $user['city'],
            'employeeCode' => $user['employee_code'],
        ];
        if ($user['role_slug'] === 'affiliate') {
            $a = DB::first('SELECT partner_code, tier, status FROM affiliates WHERE user_id = ?', [$user['id']]);
            $profile['affiliate'] = $a ? ['partnerCode' => $a['partner_code'], 'tier' => $a['tier'], 'status' => $a['status']] : null;
        }
        if ($user['role_slug'] === 'student') {
            $s = DB::first('SELECT student_code, city FROM students WHERE user_id = ?', [$user['id']]);
            $profile['student'] = $s ? ['studentCode' => $s['student_code'], 'city' => $s['city']] : null;
        }

        // The portal this account opens and where it lands, from data (Phase 1.3.1), and its roles and
        // permissions resolved across every assigned role (Stage 1.3.2). UI routing only: every API call is
        // still authorized by the session, roles and permissions on the server. `role` stays the primary role.
        $resolved = RoleResolver::resolve($user);
        $portal = $resolved['portal'];
        return [
            'id' => $user['uuid'],
            'name' => $user['full_name'],
            'email' => $user['email'],
            'role' => $user['role_slug'],
            'roleName' => $user['role_name'],
            'portal' => $portal,
            'home' => PortalAccess::home($portal),
            'portals' => $resolved['portals'],
            // Stage 1.3.3: the application behind the portal, and every application open to the user. null
            // (not []) while migration 029 isn't applied: "not known", so clients keep their earlier rules.
            'application' => ApplicationAccess::resolve($user)['portalApp']['slug'] ?? null,
            'applications' => ApplicationAccess::resolve($user)['available'] ? array_values(array_map(static fn (array $a): array => [
                'slug' => $a['slug'],
                'name' => $a['name'],
                'path' => $a['path'],
                'status' => $a['status'],
            ], array_filter(ApplicationAccess::resolve($user)['applications'], static fn (array $a) => $a['access']))) : null,
            'roles' => array_map(static fn (array $r): array => [
                'slug' => $r['slug'],
                'name' => $r['name'],
                'primary' => $r['primary'],
                'granting' => $r['granting'],
            ], $resolved['roles']),
            'permissions' => $user['permissions'] ?? $resolved['permissions'],
            'mustChangePassword' => (bool) $user['must_change_password'],
            'profile' => $profile,
            'session' => $session ? [
                'portal' => $session['portal'],
                'remember' => (bool) $session['remember'],
                'expiresAt' => self::iso($session['expires_at']),
                'signedInAt' => self::iso($session['created_at']),
            ] : null,
        ];
    }

    public static function iso(?string $mysql): ?string
    {
        return $mysql ? gmdate('Y-m-d\TH:i:s\Z', (int) strtotime($mysql . ' UTC')) : null;
    }
}
