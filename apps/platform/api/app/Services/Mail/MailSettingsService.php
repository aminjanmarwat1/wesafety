<?php

declare(strict_types=1);

namespace App\Services\Mail;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Validator;
use App\Services\ActivityLogger;
use App\Services\AuthService;

/**
 * Super Admin → Settings → Mail: the SMTP connection (mail_settings, one row), the connection test
 * and the test email. Routes are auth:super_admin + CSRF. The SMTP password is write-only: it is
 * encrypted with MAIL_ENCRYPTION_KEY before it is stored, never returned (only "set" and a mask),
 * and an empty password field keeps the stored one. The sender identity always comes from these
 * settings — a request can never choose its own From address.
 */
final class MailSettingsService
{
    private const ENCRYPTIONS = ['starttls', 'ssl', 'none'];
    private const MODES = ['preferences', 'security_only'];

    private static ?array $row = null;

    /** The stored settings row (or defaults when nothing was saved yet). */
    public static function row(bool $fresh = false): array
    {
        if (self::$row === null || $fresh) {
            $r = null;
            try {
                $r = DB::first('SELECT s.*, u.full_name AS updated_by_name FROM mail_settings s LEFT JOIN users u ON u.id = s.updated_by WHERE s.id = 1');
            } catch (\PDOException) {
                // Not migrated yet: behave as "not configured".
            }
            self::$row = $r ?: [
                'enabled' => 0, 'transport' => 'smtp', 'host' => null, 'port' => null, 'encryption' => 'starttls', 'auth' => 1, 'username' => null,
                'password_encrypted' => null, 'from_email' => null, 'from_name' => null, 'reply_to' => null, 'notification_mode' => 'preferences',
                'last_test_at' => null, 'last_test_ok' => null, 'last_success_at' => null, 'last_error' => null, 'updated_at' => null, 'updated_by_name' => null,
            ];
        }
        return self::$row;
    }

    /** Everything needed to send is present (and the stored password can be decrypted). */
    public static function configured(?array $s = null): bool
    {
        $s ??= self::row();
        if (empty($s['host']) || empty($s['port']) || empty($s['from_email'])) {
            return false;
        }
        if ((int) $s['auth'] === 1) {
            return !empty($s['username']) && MailCrypto::decrypt($s['password_encrypted'] ?? null) !== null;
        }
        return true;
    }

    /** Email is switched on and can be sent. */
    public static function deliveryEnabled(): bool
    {
        $s = self::row();
        return (int) $s['enabled'] === 1 && self::configured($s);
    }

    /** Notification emails (not only account / security ones) are wanted. */
    public static function notificationEmails(): bool
    {
        return self::deliveryEnabled() && self::row()['notification_mode'] === 'preferences';
    }

    /** The settings for SmtpTransport, with the decrypted password (server memory only). */
    public static function transportSettings(): array
    {
        $s = self::row();
        $s['password'] = (int) $s['auth'] === 1 ? (MailCrypto::decrypt($s['password_encrypted'] ?? null) ?? '') : '';
        unset($s['password_encrypted']);
        return $s;
    }

    /** GET /api/settings/mail — safe metadata only (never the password or the key). */
    public static function view(): array
    {
        $s = self::row(true);
        $hasPassword = !empty($s['password_encrypted']);
        $configured = self::configured($s);
        $stats = null;
        try {
            $r = DB::first("SELECT SUM(status IN ('pending','sending')) AS pending, SUM(status = 'failed') AS failed,
                                   SUM(status = 'sent' AND sent_at >= ?) AS sent24h,
                                   SUM(status = 'skipped' AND last_error_category = 'delivery_unknown') AS review
                            FROM mail_outbox", [gmdate('Y-m-d H:i:s', time() - 86400)]);
            $stats = ['pending' => (int) ($r['pending'] ?? 0), 'failed' => (int) ($r['failed'] ?? 0), 'sent24h' => (int) ($r['sent24h'] ?? 0), 'review' => (int) ($r['review'] ?? 0)];
        } catch (\PDOException) {
        }
        return [
            'enabled' => (int) $s['enabled'] === 1,
            'transport' => 'smtp',
            'host' => (string) ($s['host'] ?? ''),
            'port' => $s['port'] !== null ? (int) $s['port'] : null,
            'encryption' => (string) $s['encryption'],
            'auth' => (int) $s['auth'] === 1,
            'username' => (string) ($s['username'] ?? ''),
            'passwordSet' => $hasPassword,
            'passwordMasked' => $hasPassword ? '••••••••' : null,
            // false: a password is stored but the server's MAIL_ENCRYPTION_KEY can't open it (key changed).
            'passwordReadable' => $hasPassword ? MailCrypto::decrypt($s['password_encrypted']) !== null : null,
            'fromEmail' => (string) ($s['from_email'] ?? ''),
            'fromName' => (string) ($s['from_name'] ?? ''),
            'replyTo' => (string) ($s['reply_to'] ?? ''),
            'notificationMode' => (string) $s['notification_mode'],
            'configured' => $configured,
            'status' => !$configured ? 'not_configured' : ((int) $s['enabled'] === 1 ? 'enabled' : 'disabled'),
            'keyReady' => MailCrypto::ready(),
            'frontendUrl' => (string) Config::get('app.mail.frontend_url', ''),
            'lastTest' => $s['last_test_at'] ? ['at' => AuthService::iso($s['last_test_at']), 'ok' => (bool) $s['last_test_ok'], 'message' => $s['last_test_ok'] ? null : $s['last_error']] : null,
            'lastSuccessAt' => AuthService::iso($s['last_success_at']),
            'lastError' => $s['last_error'],
            'outbox' => $stats,
            'updatedAt' => AuthService::iso($s['updated_at']),
            'updatedBy' => $s['updated_by_name'],
        ];
    }

    /** PUT /api/settings/mail — every field validated here; an empty password keeps the stored one. */
    public static function save(Request $request): array
    {
        $cur = self::row(true);
        $in = static fn (string $k) => $request->input($k);
        $str = static fn (string $k) => is_scalar($in($k)) ? trim((string) $in($k)) : '';
        $host = strtolower($str('host'));
        $port = $in('port');
        $encryption = $str('encryption') ?: 'starttls';
        $auth = $in('auth');
        $username = $str('username');
        $password = is_string($in('password')) ? (string) $in('password') : '';
        $fromEmail = mb_strtolower($str('fromEmail'));
        $fromName = (string) preg_replace('/[\r\n\t]+/', ' ', $str('fromName'));
        $replyTo = mb_strtolower($str('replyTo'));
        $mode = $str('notificationMode') ?: 'preferences';
        $enabled = $in('enabled');

        $errors = [];
        if ($host === '') {
            $errors['host'] = 'Enter the SMTP server, e.g. smtp.example.com.';
        } elseif (mb_strlen($host) > 190 || !preg_match('/^(?=.{1,190}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$|^\d{1,3}(\.\d{1,3}){3}$|^\[?[0-9a-f:]+\]?$/', $host)) {
            $errors['host'] = 'Enter just the server name or IP address (no "smtp://" and no port).';
        }
        $portNum = is_int($port) ? $port : (is_string($port) && ctype_digit($port) ? (int) $port : 0);
        if ($portNum < 1 || $portNum > 65535) {
            $errors['port'] = 'Enter the SMTP port (usually 587 for STARTTLS or 465 for SSL).';
        }
        if (!in_array($encryption, self::ENCRYPTIONS, true)) {
            $errors['encryption'] = 'Choose STARTTLS, SSL/TLS or none.';
        } elseif ($encryption === 'none' && !self::loopback($host)) {
            $errors['encryption'] = 'Unencrypted SMTP is only allowed to a mail relay on this server (localhost). Use STARTTLS or SSL/TLS.';
        }
        if (!is_bool($auth)) {
            $errors['auth'] = 'Choose whether the server needs a username and password.';
        }
        if ($auth === true) {
            if ($username === '') {
                $errors['username'] = 'Enter the SMTP username.';
            } elseif (mb_strlen($username) > 190 || preg_match('/[\x00-\x1F\x7F]/', $username)) {
                $errors['username'] = 'Keep the username under 190 characters, on one line.';
            }
            if ($password === '' && empty($cur['password_encrypted'])) {
                $errors['password'] = 'Enter the SMTP password.';
            }
        }
        if ($password !== '') {
            if (mb_strlen($password) > 500 || preg_match('/[\r\n]/', $password)) {
                $errors['password'] = 'Enter the password on one line (up to 500 characters).';
            } elseif (!MailCrypto::ready()) {
                $errors['password'] = 'The server has no MAIL_ENCRYPTION_KEY yet, so the password can\'t be stored safely. Ask whoever runs the server to set it.';
            }
        }
        if ($fromEmail === '' || Validator::email($fromEmail)) {
            $errors['fromEmail'] = 'Enter the address emails come from, e.g. no-reply@example.com.';
        }
        if (mb_strlen($fromName) < 2 || mb_strlen($fromName) > 120 || preg_match('/[<>"\x00-\x1F\x7F]/', $fromName)) {
            $errors['fromName'] = 'Enter the sender name people see (2–120 characters, no quotes or angle brackets).';
        }
        if ($replyTo !== '' && Validator::email($replyTo)) {
            $errors['replyTo'] = 'Enter a valid reply-to address, or leave it empty.';
        }
        if (!in_array($mode, self::MODES, true)) {
            $errors['notificationMode'] = 'Choose which emails are sent.';
        }
        if (!is_bool($enabled)) {
            $errors['enabled'] = 'Choose whether email delivery is on.';
        }
        if ($errors) {
            throw HttpException::validation($errors, (string) reset($errors));
        }

        $new = [
            'host' => $host, 'port' => $portNum, 'encryption' => $encryption, 'auth' => $auth ? 1 : 0, 'username' => $auth ? $username : null,
            'from_email' => $fromEmail, 'from_name' => $fromName, 'reply_to' => $replyTo !== '' ? $replyTo : null, 'notification_mode' => $mode, 'enabled' => $enabled ? 1 : 0,
        ];
        $passwordEnc = $auth ? ($password !== '' ? MailCrypto::encrypt($password) : $cur['password_encrypted']) : null;
        if ($enabled && !self::configured(['host' => $host, 'port' => $portNum, 'from_email' => $fromEmail, 'auth' => $new['auth'], 'username' => $new['username'], 'password_encrypted' => $passwordEnc])) {
            throw HttpException::validation(['enabled' => 'Finish the connection details (and a readable password) before switching email on.'], 'Finish the connection details before switching email on.');
        }
        $changed = [];
        foreach ($new as $col => $v) {
            if ((string) ($cur[$col] ?? '') !== (string) ($v ?? '')) {
                $changed[] = $col;
            }
        }
        if ($password !== '' || ($passwordEnc === null && $cur['password_encrypted'] !== null)) {
            $changed[] = 'password';
        }
        // A test result only describes the connection it was made with.
        $connectionChanged = (bool) array_intersect($changed, ['host', 'port', 'encryption', 'auth', 'username', 'password']);

        DB::transaction(function () use ($request, $new, $passwordEnc, $changed, $connectionChanged): void {
            DB::query(
                'INSERT INTO mail_settings (id, enabled, transport, host, port, encryption, auth, username, password_encrypted, from_email, from_name, reply_to, notification_mode, updated_by)
                 VALUES (1, ?, \'smtp\', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), host = VALUES(host), port = VALUES(port), encryption = VALUES(encryption), auth = VALUES(auth),
                    username = VALUES(username), password_encrypted = VALUES(password_encrypted), from_email = VALUES(from_email), from_name = VALUES(from_name),
                    reply_to = VALUES(reply_to), notification_mode = VALUES(notification_mode), updated_by = VALUES(updated_by)',
                [$new['enabled'], $new['host'], $new['port'], $new['encryption'], $new['auth'], $new['username'], $passwordEnc, $new['from_email'], $new['from_name'],
                    $new['reply_to'], $new['notification_mode'], $request->userId()],
            );
            if ($connectionChanged) {
                DB::query('UPDATE mail_settings SET last_test_at = NULL, last_test_ok = NULL, last_error = NULL WHERE id = 1');
            }
            if ($changed) {
                // Field names only — never a password or any other secret.
                ActivityLogger::log($request, 'mail.settings_updated', 'Updated the mail settings: ' . implode(', ', $changed), null,
                    ['changed' => $changed, 'enabled' => (bool) $new['enabled']]);
            }
        });
        self::$row = null;
        return self::view();
    }

    /** POST /api/settings/mail/test-connection — connects and authenticates with the saved settings. */
    public static function testConnection(Request $request): array
    {
        $s = self::row(true);
        if (!self::configured($s)) {
            throw new HttpException(409, 'Save the connection details (and password) before testing.', null, 'mail_not_configured');
        }
        $r = (new SmtpTransport(self::transportSettings()))->testConnection();
        self::recordTest($r);
        ActivityLogger::log($request, 'mail.connection_tested', $r['ok'] ? 'Mail server connection test passed' : 'Mail server connection test failed (' . $r['category'] . ')', null,
            ['ok' => $r['ok'], 'category' => $r['category'] ?? null]);
        return ['ok' => $r['ok'], 'category' => $r['category'] ?? null, 'message' => $r['ok'] ? 'Connected and signed in to the mail server.' : $r['message'], 'settings' => self::view()];
    }

    /**
     * POST /api/settings/mail/test-email {to} — sends one test email to the address the Super Admin
     * typed (never anyone else), at most app.mail.test_emails_per_hour an hour. Works before email
     * is switched on, so the setup can be checked first.
     */
    public static function sendTest(Request $request): array
    {
        $to = mb_strtolower(trim($request->str('to')));
        if ($to === '' || Validator::email($to)) {
            throw HttpException::validation(['to' => 'Enter the address to send the test email to.'], 'Enter a valid email address.');
        }
        $s = self::row(true);
        if (!self::configured($s)) {
            throw new HttpException(409, 'Save the connection details (and password) before sending a test email.', null, 'mail_not_configured');
        }
        $uid = $request->userId();
        $max = (int) Config::get('app.mail.test_emails_per_hour', 10);
        $recent = (int) DB::value("SELECT COUNT(*) FROM mail_outbox WHERE category = 'test' AND event_key LIKE ? AND created_at >= ?",
            ["test:{$uid}:%", gmdate('Y-m-d H:i:s', time() - 3600)]);
        if ($recent >= $max) {
            throw new HttpException(429, "You've sent {$max} test emails in the last hour. Please wait a little.", null, 'too_many_attempts');
        }
        $first = (string) explode(' ', (string) ($request->user['full_name'] ?? ''))[0];
        $result = MailOutbox::sendNow('test', 'test', null, $to, ['firstName' => $first], "test:{$uid}:" . bin2hex(random_bytes(8)));
        self::recordTest($result);
        ActivityLogger::log($request, 'mail.test_sent', $result['ok'] ? 'Sent a test email to ' . MailOutbox::mask($to) : 'Test email to ' . MailOutbox::mask($to) . ' failed (' . $result['category'] . ')', null,
            ['ok' => $result['ok'], 'category' => $result['category'] ?? null]);
        return [
            'ok' => $result['ok'],
            'category' => $result['category'] ?? null,
            'message' => $result['ok']
                ? 'The mail server accepted the test email. Check the inbox (and spam folder) of ' . $to . ' — acceptance doesn\'t guarantee delivery.'
                : $result['message'],
            'settings' => self::view(),
        ];
    }

    /** Remembers the outcome of the latest test or delivery (sanitised message only). */
    public static function recordTest(array $r): void
    {
        $now = DB::now();
        DB::query(
            'UPDATE mail_settings SET last_test_at = ?, last_test_ok = ?, last_error = ?, last_success_at = IF(?, ?, last_success_at) WHERE id = 1',
            [$now, $r['ok'] ? 1 : 0, $r['ok'] ? null : mb_substr((string) $r['message'], 0, 255), $r['ok'] ? 1 : 0, $now],
        );
        self::$row = null;
    }

    /** Remembers a delivery outcome without touching the test fields. */
    public static function recordDelivery(bool $ok, ?string $message): void
    {
        DB::query($ok ? 'UPDATE mail_settings SET last_success_at = ? WHERE id = 1' : 'UPDATE mail_settings SET last_error = ? WHERE id = 1',
            [$ok ? DB::now() : mb_substr((string) $message, 0, 255)]);
        self::$row = null;
    }

    private static function loopback(string $host): bool
    {
        return in_array(trim($host, '[]'), ['localhost', '127.0.0.1', '::1'], true);
    }
}
