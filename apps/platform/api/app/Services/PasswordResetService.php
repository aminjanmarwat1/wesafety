<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Str;
use App\Helpers\Validator;
use App\Models\Session;
use App\Models\User;
use App\Services\Mail\MailCrypto;
use App\Services\Mail\MailOutbox;
use App\Services\Mail\MailSettingsService;
use App\Services\Mail\MailTemplates;

/**
 * "Forgot password" by email, on the existing password_reset_tokens table (migration 001).
 *
 * POST /api/auth/forgot-password {email} always answers the same way, so it never reveals whether
 * an address has an account. For an active account (and only while email is on) it creates a
 * 256-bit random token, stores only its SHA-256, invalidates earlier unused links, and queues the
 * email (the link is stored encrypted until it is sent, then wiped — see MailOutbox). The link is
 * built from the trusted frontend URL, never from the request's Host header. Limits: a few requests
 * per address and per network an hour.
 *
 * POST /api/auth/reset-password {token, password, confirmPassword} accepts a link once, before it
 * expires, for an active account; it sets the new password (policy enforced), signs the account out
 * everywhere and sends the usual "password changed" security notice. Tokens and links are never
 * logged.
 */
final class PasswordResetService
{
    public const GENERIC = 'Your password-reset request was accepted for processing. If the account is eligible and email delivery is available, a reset link will be emailed. Delivery is not guaranteed; check your inbox and spam folder.';

    public static function request(Request $request): array
    {
        $email = mb_strtolower($request->str('email'));
        if ($email === '' || Validator::email($email)) {
            throw HttpException::validation(['email' => 'Enter the email address you sign in with.']);
        }
        $ip = $request->ip();
        $perIp = (int) Config::get('app.mail.reset_requests_per_hour_per_ip', 10);
        $recentIp = (int) DB::value("SELECT COUNT(*) FROM user_activity_logs WHERE module = 'auth' AND action = 'auth.password_reset_requested' AND ip_address = ? AND created_at >= ?",
            [$ip, gmdate('Y-m-d H:i:s', time() - 3600)]);
        if ($recentIp >= $perIp) {
            throw new HttpException(429, 'Too many reset requests from this network. Please try again later.', null, 'too_many_attempts');
        }

        $u = DB::first('SELECT u.id, u.full_name, u.email, u.status FROM users u WHERE u.email = ? AND u.deleted_at IS NULL', [$email]);
        $minutes = (int) Config::get('app.mail.reset_token_minutes', 30);
        $send = $u && $u['status'] === 'active' && MailSettingsService::deliveryEnabled() && MailCrypto::ready();
        if ($send) {
            $perEmail = (int) Config::get('app.mail.reset_requests_per_hour_per_email', 3);
            $recent = (int) DB::value('SELECT COUNT(*) FROM password_reset_tokens WHERE user_id = ? AND created_at >= ?', [(int) $u['id'], gmdate('Y-m-d H:i:s', time() - 3600)]);
            $send = $recent < $perEmail;
        }
        try {
            DB::transaction(function () use ($request, $u, $send, $minutes): void {
                if ($send) {
                    $uid = (int) $u['id'];
                    $token = Str::token();
                    // One live link at a time: an earlier unused link stops working.
                    DB::query('UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL', [DB::now(), $uid]);
                    DB::query('INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)',
                        [$uid, hash('sha256', $token), gmdate('Y-m-d H:i:s', time() + $minutes * 60), DB::now()]);
                    $rowId = DB::lastId();
                    MailOutbox::queuePasswordReset($uid, (string) $u['email'], (string) explode(' ', (string) $u['full_name'])[0],
                        MailTemplates::url('/reset-password?token=' . $token), $minutes, "reset:{$rowId}");
                    unset($token);
                }
                // Logged for every request — never the email typed or a token.
                ActivityLogger::log($request, 'auth.password_reset_requested', 'Requested a password-reset email', null, null, $send ? (int) $u['id'] : null);
            });
        } catch (\Throwable) {
            // An eligible account must not become identifiable through a queue/processing error.
            error_log('Password-reset processing failed; generic acceptance response preserved.');
        }
        return ['message' => self::GENERIC];
    }

    public static function reset(Request $request): array
    {
        $token = $request->str('token');
        $password = $request->text('password');
        $confirm = $request->text('confirmPassword');
        $invalid = static fn () => new HttpException(422, 'This reset link is invalid or has expired. Ask for a new one.', ['token' => 'This reset link is invalid or has expired. Ask for a new one.'], 'reset_link_invalid');
        if (!preg_match('/^[a-f0-9]{64}$/', $token)) {
            throw $invalid();
        }
        $hash = hash('sha256', $token);
        $row = DB::first('SELECT t.id, t.user_id, t.expires_at, t.used_at, u.status, r.slug AS role FROM password_reset_tokens t JOIN users u ON u.id = t.user_id
                            JOIN roles r ON r.id = u.role_id WHERE t.token_hash = ? AND u.deleted_at IS NULL', [$hash]);
        if (!$row || $row['used_at'] !== null || strtotime($row['expires_at'] . ' UTC') <= time() || $row['status'] !== 'active') {
            throw $invalid();
        }
        $errors = array_filter([
            'password' => Validator::password($password, 'Choose a new password.'),
            'confirmPassword' => $confirm === '' ? 'Confirm your new password.' : ($confirm !== $password ? "The passwords don't match." : null),
        ]);
        if ($errors) {
            throw HttpException::validation($errors);
        }
        $uid = (int) $row['user_id'];
        DB::transaction(function () use ($request, $row, $uid, $password, $invalid): void {
            // Single use, even if two requests race with the same link.
            if (DB::query('UPDATE password_reset_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL AND expires_at > ?', [DB::now(), (int) $row['id'], DB::now()])->rowCount() !== 1) {
                throw $invalid();
            }
            DB::query('UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL', [DB::now(), $uid]);
            User::updatePassword($uid, password_hash($password, PASSWORD_DEFAULT), false);
            Session::revokeAllFor($uid);
            // The existing "password changed" security notice (in-app + email) — no token or password logged.
            ActivityLogger::log($request, 'auth.password_changed', 'Password changed with an emailed reset link', null, ['via' => 'reset_link'], $uid);
        });
        return ['signInPath' => $row['role'] === 'super_admin' ? '/admin' : '/login'];
    }

    /** Whether "Forgot password" can work right now (shown on the sign-in pages). */
    public static function available(): bool
    {
        return MailSettingsService::deliveryEnabled() && MailCrypto::ready();
    }
}
