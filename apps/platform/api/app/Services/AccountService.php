<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Models\Session;
use App\Services\Mail\MailSettingsService;

/**
 * The signed-in user's own account settings (/api/account/*), shared by every portal:
 * security (password age, sessions, sign-in history), session sign-out, per-portal preferences
 * (user_preferences) and — for staff — their own profile. Who the user is comes from the session
 * only; nothing in a URL or body can point at another account.
 *
 * Sessions are shown by an opaque reference derived one-way from the stored token hash — never the
 * row id, the token, its hash or the IP address. The password itself is changed by the existing
 * POST /api/auth/change-password; notification preferences stay with NotificationService.
 */
final class AccountService
{
    /**
     * Per-portal preference sections, with each field's default and allowed values (bool = on/off).
     * Only preferences that change something in the app are stored; the rest of each Settings page
     * shows "not available yet".
     */
    private const PREFERENCES = [
        'admin' => [
            'general' => [
                'landingPage' => ['/admin/dashboard', ['/admin/dashboard', '/admin/orders', '/admin/commissions', '/admin/payouts', '/admin/analytics', '/admin/notifications']],
                'confirmUnsaved' => [true, 'bool'],
            ],
            'display' => [
                'theme' => ['light', ['light', 'dark', 'system']],
                'textSize' => ['default', ['small', 'default', 'large']],
                'reduceMotion' => [false, 'bool'],
            ],
        ],
        'sales_agent' => [
            'sales' => [
                'leadPriority' => ['medium', ['high', 'medium', 'low']],
                'courseView' => ['price', ['price', 'popular', 'name']],
            ],
            'display' => [
                'theme' => ['light', ['light', 'dark', 'system']],
                'compact' => [false, 'bool'],
                'density' => ['comfortable', ['comfortable', 'compact']],
            ],
        ],
        'student' => [
            'learning' => [
                'courseView' => ['grid', ['grid', 'list']],
                'resume' => [true, 'bool'],
            ],
        ],
        'affiliate' => [],
    ];

    private const LOGIN_ACTIONS = ['auth.login', 'auth.login_failed', 'auth.password_check_failed'];
    private const PASSWORD_ACTIONS = ['auth.password_changed', 'auth.password_change_forced'];

    // ================================================================== security

    /** GET /api/account/security */
    public static function security(Request $request): array
    {
        $uid = $request->userId();
        $user = $request->user;
        $changed = DB::value(
            "SELECT MAX(created_at) FROM user_activity_logs
              WHERE (user_id = ? AND action IN ('auth.password_changed', 'auth.password_change_forced'))
                 OR (target_id = ? AND action = 'team.password_reset')",
            [$uid, $uid],
        );
        $session = (array) Config::get('app.session');
        return [
            'passwordChangedAt' => AuthService::iso($changed ?: (string) ($user['created_at'] ?? '')),
            'passwordChangeKnown' => (bool) $changed,
            'mustChangePassword' => (bool) ($user['must_change_password'] ?? false),
            'twoFactor' => array_intersect_key(MfaService::state($request), ['available'=>true,'enabled'=>true]),
            'sessions' => self::sessions($request),
            'logins' => self::logins($uid),
            'policy' => [
                'lifetimeHours' => intdiv((int) ($session['lifetime_minutes'] ?? 480), 60),
                'rememberDays' => (int) ($session['remember_days'] ?? 30),
                'idleMinutes' => (int) ($session['idle_minutes'] ?? 120),
            ],
        ];
    }

    /**
     * The user's live sessions, newest activity first. Browser / OS / kind come from the user agent;
     * the current session is flagged so it can't be signed out from here (Sign Out does that).
     * @return list<array<string, mixed>>
     */
    public static function sessions(Request $request): array
    {
        $current = (int) ($request->session['id'] ?? 0);
        $rows = DB::all(
            'SELECT id, token_hash, user_agent, remember, created_at, last_activity_at, expires_at FROM user_sessions
              WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY (id = ?) DESC, COALESCE(last_activity_at, created_at) DESC, id DESC',
            [$request->userId(), DB::now(), $current],
        );
        return array_map(static function (array $s) use ($current): array {
            $ua = self::agent((string) $s['user_agent']);
            return [
                'id' => self::ref((string) $s['token_hash']),
                'device' => $ua['device'],
                'browser' => $ua['browser'],
                'os' => $ua['os'],
                'kind' => $ua['kind'],
                'remembered' => (bool) $s['remember'],
                'signedInAt' => AuthService::iso((string) $s['created_at']),
                'lastActiveAt' => AuthService::iso((string) ($s['last_activity_at'] ?? $s['created_at'])),
                'expiresAt' => AuthService::iso((string) $s['expires_at']),
                'current' => (int) $s['id'] === $current,
            ];
        }, $rows);
    }

    /**
     * POST /api/account/sessions/revoke {ids: ["SES-…"] | "others"} — signs out the user's own other
     * sessions. References that aren't one of your live sessions are ignored; the session in use
     * can't be signed out here.
     * @return array{revoked: int}
     */
    public static function revokeSessions(Request $request): array
    {
        $uid = $request->userId();
        $current = (int) ($request->session['id'] ?? 0);
        $ids = $request->input('ids');
        if ($ids !== 'others' && (!is_array($ids) || !$ids || count($ids) > 50)) {
            throw HttpException::validation(['ids' => 'Choose the sessions to sign out.'], 'Choose the sessions to sign out.');
        }
        $live = DB::all('SELECT id, token_hash FROM user_sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?', [$uid, DB::now()]);
        $byRef = [];
        foreach ($live as $s) {
            $byRef[self::ref((string) $s['token_hash'])] = (int) $s['id'];
        }
        if ($ids === 'others') {
            $targets = array_values(array_filter($byRef, static fn ($id) => $id !== $current));
        } else {
            $targets = [];
            foreach ($ids as $ref) {
                if (is_string($ref) && isset($byRef[$ref])) {
                    if ($byRef[$ref] === $current) {
                        throw HttpException::validation(['ids' => "Use Sign Out to end the session you're using."], "Use Sign Out to end the session you're using.");
                    }
                    $targets[] = $byRef[$ref];
                }
            }
        }
        $targets = array_values(array_unique($targets));
        if ($targets) {
            DB::transaction(function () use ($request, $targets, $uid): void {
                foreach ($targets as $id) {
                    Session::revoke($id);
                }
                $n = count($targets);
                ActivityLogger::log($request, 'auth.sessions_revoked', "Signed out {$n} other session(s)", $uid, ['count' => $n], null, 'user');
            });
        }
        return ['revoked' => count($targets)];
    }

    /** @return list<array<string, mixed>> recent sign-ins and failed password checks (device only, never the IP) */
    private static function logins(int $uid): array
    {
        $b = new \App\Helpers\SqlParams();
        $rows = DB::all(
            'SELECT id, action, user_agent, created_at FROM user_activity_logs WHERE user_id = ' . $b->add($uid) . ' AND action IN ' . $b->in(self::LOGIN_ACTIONS)
            . ' ORDER BY created_at DESC, id DESC LIMIT 10',
            $b->all(),
        );
        return array_map(static function (array $l): array {
            $ua = self::agent((string) $l['user_agent']);
            return [
                'id' => sprintf('LG-%06d', (int) $l['id']),
                'at' => AuthService::iso((string) $l['created_at']),
                'success' => $l['action'] === 'auth.login',
                'device' => $ua['browser'] . ($ua['os'] !== '' ? " on {$ua['os']}" : ''),
                'note' => match ($l['action']) {
                    'auth.login' => 'Signed in',
                    'auth.login_failed' => 'Wrong password',
                    default => 'Wrong password entered while signed in',
                },
            ];
        }, $rows);
    }

    /** An opaque, stable reference for a session — derived one-way from the stored token hash. */
    private static function ref(string $tokenHash): string
    {
        return 'SES-' . substr(hash('sha256', 'session-ref|' . $tokenHash), 0, 20);
    }

    /** @return array{browser: string, os: string, kind: string, device: string} */
    private static function agent(string $ua): array
    {
        $browser = match (true) {
            str_contains($ua, 'Edg/') => 'Edge',
            str_contains($ua, 'OPR/') => 'Opera',
            str_contains($ua, 'Firefox/') => 'Firefox',
            str_contains($ua, 'Chrome/') => 'Chrome',
            str_contains($ua, 'Safari/') => 'Safari',
            default => 'Browser',
        };
        $os = match (true) {
            str_contains($ua, 'Android') => 'Android',
            str_contains($ua, 'iPhone'), str_contains($ua, 'iPad') => 'iOS',
            str_contains($ua, 'Windows') => 'Windows',
            str_contains($ua, 'Mac OS') => 'macOS',
            str_contains($ua, 'Linux') => 'Linux',
            default => '',
        };
        $mobile = in_array($os, ['Android', 'iOS'], true) || str_contains($ua, 'Mobile');
        return ['browser' => $browser, 'os' => $os, 'kind' => $mobile ? 'mobile' : 'desktop', 'device' => $mobile ? 'Phone' : 'Computer'];
    }

    // ================================================================== preferences

    /** The preference schema a user's portal uses (Super Admin shares the Admin one). */
    private static function portalKey(Request $request): string
    {
        $portal = (string) ($request->user['role_portal'] ?? 'student');
        return match ($portal) {
            'super_admin', 'admin', 'staff' => 'admin',
            'sales_agent', 'affiliate' => $portal,
            default => 'student',
        };
    }

    /** GET /api/account/preferences */
    public static function preferences(Request $request): array
    {
        $key = self::portalKey($request);
        $schema = self::PREFERENCES[$key];
        $raw = DB::value('SELECT preferences FROM user_preferences WHERE user_id = ?', [$request->userId()]);
        $saved = is_string($raw) ? (json_decode($raw, true) ?: []) : [];
        $prefs = $defaults = $savedAt = [];
        foreach ($schema as $section => $fields) {
            foreach ($fields as $field => [$default, $allowed]) {
                $defaults[$section][$field] = $default;
                $v = $saved['sections'][$section][$field] ?? null;
                $prefs[$section][$field] = self::accepts($allowed, $v) ? $v : $default;
            }
            $at = $saved['savedAt'][$section] ?? null;
            $savedAt[$section] = is_string($at) ? $at : null;
        }
        return ['portal' => $key, 'preferences' => (object) $prefs, 'defaults' => (object) $defaults, 'savedAt' => (object) $savedAt];
    }

    /** PUT /api/account/preferences {section, value} — one section, validated against the user's own portal. */
    public static function savePreferences(Request $request): array
    {
        $key = self::portalKey($request);
        $section = $request->str('section');
        $schema = self::PREFERENCES[$key][$section] ?? null;
        if ($schema === null) {
            throw HttpException::validation(['section' => 'Choose a settings section you can change.'], 'Choose a settings section you can change.');
        }
        $value = $request->input('value');
        if (!is_array($value)) {
            throw HttpException::validation(['value' => 'Send the settings for this section.'], 'Send the settings for this section.');
        }
        $clean = [];
        foreach ($schema as $field => [, $allowed]) {
            $v = $value[$field] ?? null;
            if (!self::accepts($allowed, $v)) {
                $msg = $allowed === 'bool' ? 'Choose on or off.' : 'Choose one of the options.';
                throw HttpException::validation([$field => $msg], $msg);
            }
            $clean[$field] = $v;
        }
        DB::transaction(function () use ($request, $section, $clean): void {
            $uid = $request->userId();
            $raw = DB::value('SELECT preferences FROM user_preferences WHERE user_id = ? FOR UPDATE', [$uid]);
            $doc = is_string($raw) ? (json_decode($raw, true) ?: []) : [];
            $changed = ($doc['sections'][$section] ?? null) !== $clean;
            $doc['sections'][$section] = $clean;
            $doc['savedAt'][$section] = AuthService::iso(DB::now());
            DB::query(
                'INSERT INTO user_preferences (user_id, preferences) VALUES (?, ?) ON DUPLICATE KEY UPDATE preferences = VALUES(preferences)',
                [$uid, json_encode($doc, JSON_UNESCAPED_SLASHES)],
            );
            if ($changed) {
                ActivityLogger::log($request, 'account.preferences_updated', "Updated their {$section} settings", $uid, ['section' => $section], null, 'user');
            }
        });
        return self::preferences($request);
    }

    private static function accepts(array|string $allowed, mixed $v): bool
    {
        return $allowed === 'bool' ? is_bool($v) : (is_string($v) && in_array($v, $allowed, true));
    }

    // ================================================================== staff profile

    /** Staff only — affiliates, agents and learners have their own profile endpoints. */
    private static function staff(Request $request): array
    {
        if (!in_array($request->user['role_portal'] ?? '', ['super_admin', 'admin', 'staff'], true)) {
            throw HttpException::forbidden('This is only available to TST staff.');
        }
        $u = DB::first(
            'SELECT u.*, r.name AS role_name, d.name AS department_name FROM users u JOIN roles r ON r.id = u.role_id
               LEFT JOIN departments d ON d.id = u.department_id WHERE u.id = ? AND u.deleted_at IS NULL',
            [$request->userId()],
        );
        if (!$u) {
            throw HttpException::notFound('Your account was not found.');
        }
        return $u;
    }

    /** GET /api/account/profile — the signed-in staff member's own account. */
    public static function profile(Request $request): array
    {
        $u = self::staff($request);
        $activity = array_map(
            static fn ($l) => TeamService::presentActivity($l) + ['kind' => self::activityKind((string) $l['action'])],
            DB::all(
                "SELECT l.*, a.full_name AS actor_name FROM user_activity_logs l LEFT JOIN users a ON a.id = l.user_id
                  WHERE l.user_id = ? AND l.action NOT IN ('auth.login', 'auth.logout', 'auth.login_failed', 'auth.password_check_failed')
                  ORDER BY l.created_at DESC, l.id DESC LIMIT 12",
                [(int) $u['id']],
            ),
        );
        // Sign-in rows carry the IP in TeamService's wording; the profile shows the device instead.
        foreach ($activity as &$a) {
            unset($a['action']);
        }
        unset($a);
        return [
            'name' => $u['full_name'],
            'email' => $u['email'],
            'phone' => (string) ($u['phone'] ?? ''),
            'city' => (string) ($u['city'] ?? ''),
            'jobTitle' => (string) ($u['job_title'] ?? ''),
            'role' => $u['role_name'],
            'department' => (string) ($u['department_name'] ?? ''),
            'employeeCode' => (string) ($u['employee_code'] ?? ''),
            'photo' => TeamService::photoUrl($u),
            'joinedAt' => AuthService::iso((string) $u['created_at']),
            'lastLoginAt' => AuthService::iso($u['last_login_at']),
            'isSuperAdmin' => ($request->user['role_portal'] ?? '') === 'super_admin',
            // Resolved across all of the user's roles (Stage 1.3.2), the same list the API enforces.
            'permissions' => RoleResolver::resolve($u)['permissions'],
            'activity' => $activity,
        ];
    }

    /** PUT /api/account/profile {phone, city} — name, email, role, department and job title stay with a Super Admin (Team). */
    public static function updateProfile(Request $request): array
    {
        $u = self::staff($request);
        $phone = trim($request->str('phone'));
        $city = trim($request->str('city'));
        $errors = [];
        $digits = (string) preg_replace('/\D/', '', $phone);
        if ($phone !== '' && (!preg_match('/^\+?[\d\s()-]+$/', $phone) || strlen($digits) < 10 || strlen($digits) > 15)) {
            $errors['phone'] = 'Enter a valid phone number, e.g. +92 300 1234567.';
        }
        if (mb_strlen($city) > 80) {
            $errors['city'] = 'Keep the city under 80 characters.';
        }
        if ($errors) {
            throw HttpException::validation($errors, (string) array_values($errors)[0]);
        }
        $sets = ['phone' => $phone !== '' ? $phone : null, 'city' => $city !== '' ? $city : null];
        $changed = array_keys(array_filter($sets, static fn ($v, $k) => (string) ($u[$k] ?? '') !== (string) ($v ?? ''), ARRAY_FILTER_USE_BOTH));
        if ($changed) {
            DB::transaction(function () use ($request, $u, $sets, $changed): void {
                DB::query('UPDATE users SET phone = ?, city = ? WHERE id = ?', [$sets['phone'], $sets['city'], (int) $u['id']]);
                ActivityLogger::log($request, 'account.profile_updated', 'Updated own contact details (' . implode(', ', $changed) . ')', (int) $u['id'], ['fields' => $changed], null, 'user');
            });
        }
        return self::profile($request);
    }

    /** PUT /api/account/profile/photo {photo: data URL | null} */
    public static function photo(Request $request): array
    {
        $u = self::staff($request);
        $photo = $request->input('photo');
        $stored = $photo === null || $photo === '' ? null : (is_string($photo) ? PhotoStorage::storeDataUrl($photo) : throw HttpException::validation(['photo' => 'Upload a JPG, PNG or WebP image.']));
        $old = $u['profile_photo'];
        DB::transaction(function () use ($request, $u, $stored): void {
            DB::query('UPDATE users SET profile_photo = ? WHERE id = ?', [$stored, (int) $u['id']]);
            ActivityLogger::log($request, 'account.profile_updated', ($stored ? 'Changed' : 'Removed') . ' own profile photo', (int) $u['id'], ['fields' => ['photo']], null, 'user');
        });
        if ($old && $old !== $stored) {
            PhotoStorage::delete((string) $old);
        }
        return self::profile($request);
    }

    private static function activityKind(string $action): string
    {
        $module = explode('.', $action)[0];
        return match (true) {
            str_starts_with($action, 'auth.') => 'security',
            in_array($module, ['account', 'team'], true) => 'account',
            in_array($module, ['orders', 'payments', 'enrollments', 'students'], true) => 'orders',
            in_array($module, ['commissions', 'commission_rules', 'wallets', 'payouts', 'transactions', 'reports'], true) => 'financial',
            in_array($module, ['affiliates', 'affiliate_links', 'referrals', 'sales', 'loyalty'], true) => 'partners',
            default => 'content',
        };
    }

    // ================================================================== platform (read-only)

    /**
     * GET /api/settings/programme — the programme rules a partner or learner may see (any signed-in
     * user): currency, time zone, referral attribution, commission hold and payout limits.
     */
    public static function programme(Request $request): array
    {
        $c = static fn (string $k, mixed $d = null) => Config::get("app.{$k}", $d);
        $portal = (string) ($request->user['role_portal'] ?? '');
        return [
            'timezone' => (string) $c('timezone', 'Asia/Karachi'),
            'currency' => (string) $c('wallets.currency', 'PKR'),
            'emailDelivery' => MailSettingsService::notificationEmails(),
            'attributionDays' => (int) $c('referrals.attribution_days', 30),
            'clickDedupeMinutes' => (int) $c('referrals.click_dedupe_minutes', 1440),
            'commissionValidationDays' => $portal === 'sales_agent' ? (int) $c('sales.validation_days', 7) : (int) $c('commissions.validation_days', 14),
            'payoutMin' => (float) $c('payouts.min_amount', 5000),
            'payoutMax' => (float) $c('payouts.max_amount', 1000000),
        ];
    }

    /**
     * GET /api/settings/platform — the platform-wide values the API runs with (config/app.php,
     * set through the server environment). Read-only: nothing here can be changed from the browser.
     * Staff only; never includes secrets, origins, cookies or database settings.
     */
    public static function platform(Request $request): array
    {
        if (!in_array($request->user['role_portal'] ?? '', ['super_admin', 'admin', 'staff'], true)) {
            throw HttpException::forbidden('This is only available to TST staff.');
        }
        $c = static fn (string $k, mixed $d = null) => Config::get("app.{$k}", $d);
        $s = (array) $c('session', []);
        $pw = (array) $c('password', []);
        $th = (array) $c('login_throttle', []);
        return [
            'general' => [
                'timezone' => (string) $c('timezone', 'Asia/Karachi'),
                'currency' => (string) $c('wallets.currency', 'PKR'),
                'environment' => (string) $c('env', 'production'),
                'learnerRegistration' => (bool) $c('registration.learner', true),
                'affiliateApplications' => (bool) $c('registration.affiliate', true),
                'emailDelivery' => MailSettingsService::deliveryEnabled(),
                'smsDelivery' => false,
                'maintenance' => (bool) $c('maintenance.enabled', false),
            ],
            'security' => [
                'twoFactor' => (bool) Config::get('app.mfa.required_for_staff', false),
                'password' => [
                    'minLength' => (int) ($pw['min_length'] ?? 10), 'upper' => (bool) ($pw['require_upper'] ?? true), 'lower' => (bool) ($pw['require_lower'] ?? true),
                    'number' => (bool) ($pw['require_number'] ?? true), 'symbol' => (bool) ($pw['require_symbol'] ?? true),
                ],
                'sessionHours' => intdiv((int) ($s['lifetime_minutes'] ?? 480), 60),
                'rememberDays' => (int) ($s['remember_days'] ?? 30),
                'idleMinutes' => (int) ($s['idle_minutes'] ?? 120),
                'maxFailedSignIns' => (int) ($th['max_per_email'] ?? 5),
                'lockoutMinutes' => (int) ($th['window_minutes'] ?? 15),
            ],
            'commissions' => [
                'defaultRate' => (float) $c('commissions.default_rate', 10),
                'validationDays' => (int) $c('commissions.validation_days', 14),
                'adminMaxRate' => (float) $c('referrals.admin_max_commission_rate', 15),
                'adminMaxFixed' => (float) $c('commissions.admin_max_fixed', 50000),
                'attributionDays' => (int) $c('referrals.attribution_days', 30),
                'clickDedupeMinutes' => (int) $c('referrals.click_dedupe_minutes', 1440),
            ],
            'sales' => [
                'defaultRate' => (float) $c('sales.default_rate', 5),
                'minRate' => (float) $c('sales.min_rate', 1),
                'adminMaxRate' => (float) $c('sales.admin_max_rate', 10),
                'maxRate' => (float) $c('sales.max_rate', 30),
                'validationDays' => (int) $c('sales.validation_days', 7),
                'refundWindowDays' => (int) $c('sales.refund_window_days', 5),
            ],
            'loyalty' => [
                'expiryMonths' => (int) $c('loyalty.expiry_months', 24),
                'pointValuePkr' => (float) $c('loyalty.point_value_pkr', 1),
                'adminAdjustLimit' => (int) $c('loyalty.admin_adjust_limit', 1000),
                'adminRewardLimit' => (int) $c('loyalty.admin_reward_limit', 5000),
            ],
            'payouts' => [
                'minAmount' => (float) $c('payouts.min_amount', 5000),
                'maxAmount' => (float) $c('payouts.max_amount', 1000000),
            ],
            'orders' => [
                'taxRate' => (float) $c('orders.tax_rate', 0),
                'adminRefundLimit' => (float) $c('orders.admin_refund_limit', 50000),
            ],
            'identity' => [
                'platformName' => (string) $c('identity.platform_name', ''),
                'organizationName' => (string) $c('identity.organization_name', ''),
                'supportEmail' => (string) $c('support.email', ''),
                'supportPhone' => (string) $c('support.phone', ''),
                'supportWhatsapp' => (string) $c('support.whatsapp', ''),
                'supportHours' => (string) $c('support.hours', ''),
            ],
            // What the Super Admin may edit (values, defaults, limits, last saves) — null for others.
            'editable' => ($request->user['role_slug'] ?? '') === 'super_admin' && ($request->session['portal'] ?? '') === 'super_admin'
                ? PlatformSettingsService::editable()
                : null,
        ];
    }
}
