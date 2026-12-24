<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Validator;
use PDOException;

/**
 * Platform settings the Super Admin edits (Settings → General): password policy, session policy,
 * failed sign-in policy, the public registration switches and the organisation / support identity.
 *
 * Storage: one row in `platform_settings` (migration 020) with the sections that have been saved.
 * Defaults are the configuration (config/app.php / .env). `apply()` runs at the start of every API
 * request and writes the saved values over the configuration with Config::set(), so the code that
 * already enforces each rule (Validator::password, AuthService sessions and throttle, the idle check
 * in AuthMiddleware, registration, HelpService contacts) uses them — there is no second
 * implementation of any of these rules.
 *
 * Nothing secret lives here, so every value may be shown to the Super Admin and recorded in the
 * audit log.
 */
final class PlatformSettingsService
{
    /**
     * section => [label, fields]; field => [config key, type, min, max, label]. Types: int, bool,
     * text (required), optional_text, email (optional), phone (optional). `hours` maps to minutes.
     */
    private const SECTIONS = [
        'mfa' => ['Staff two-factor policy', [
            'requiredForStaff' => ['app.mfa.required_for_staff', 'bool', null, null, 'Require staff two-factor authentication'],
        ]],
        'maintenance' => ['Maintenance mode', [
            'enabled' => ['app.maintenance.enabled', 'bool', null, null, 'System maintenance mode'],
        ]],
        'password' => ['Password policy', [
            'minLength' => ['app.password.min_length', 'int', 8, 64, 'Minimum password length'],
            'requireUpper' => ['app.password.require_upper', 'bool', null, null, 'Require an upper-case letter'],
            'requireLower' => ['app.password.require_lower', 'bool', null, null, 'Require a lower-case letter'],
            'requireNumber' => ['app.password.require_number', 'bool', null, null, 'Require a number'],
            'requireSymbol' => ['app.password.require_symbol', 'bool', null, null, 'Require a symbol'],
        ]],
        'sessions' => ['Session policy', [
            'sessionHours' => ['app.session.lifetime_minutes', 'hours', 1, 24, 'Normal session'],
            'rememberDays' => ['app.session.remember_days', 'int', 1, 90, 'Remembered session'],
            'idleMinutes' => ['app.session.idle_minutes', 'int', 5, 1440, 'Idle timeout'],
        ]],
        'signIn' => ['Failed sign-in policy', [
            'maxFailedAttempts' => ['app.login_throttle.max_per_email', 'int', 3, 20, 'Maximum failed sign-in attempts'],
            'lockoutMinutes' => ['app.login_throttle.window_minutes', 'int', 5, 1440, 'Lockout duration'],
        ]],
        'registration' => ['Registration', [
            'learnerRegistration' => ['app.registration.learner', 'bool', null, null, 'Learner self-registration'],
            'affiliateApplications' => ['app.registration.affiliate', 'bool', null, null, 'Public partner applications'],
        ]],
        'identity' => ['Organization & platform identity', [
            'platformName' => ['app.identity.platform_name', 'text', 2, 80, 'Platform display name'],
            'organizationName' => ['app.identity.organization_name', 'text', 2, 120, 'Organization name'],
            'supportEmail' => ['app.support.email', 'email', 0, 190, 'Support email'],
            'supportPhone' => ['app.support.phone', 'phone', 0, 20, 'Support phone'],
            'supportWhatsapp' => ['app.support.whatsapp', 'phone', 0, 20, 'Support WhatsApp'],
            'supportHours' => ['app.support.hours', 'optional_text', 0, 120, 'Support hours'],
        ]],
    ];

    private static bool $applied = false;
    private static bool $readFailed = false;

    /** Mandatory enrollment must never fall back to disabled after a failed policy read. */
    public static function requiredStaffMfa(): bool
    {
        self::apply();
        if (self::$readFailed) throw new HttpException(503,'Account security policy is temporarily unavailable. Please try again.',null,'security_policy_unavailable');
        return (bool) Config::get('app.mfa.required_for_staff', false);
    }

    /** @var array<string, array<string, mixed>>|null configuration values before any saved setting */
    private static ?array $defaults = null;

    /** @var array{sections: array<string, array<string, mixed>>, savedAt: array<string, string>}|null */
    private static ?array $saved = null;

    private static ?string $updatedBy = null;

    /** Writes the saved settings over the configuration for this request (once). */
    public static function apply(): void
    {
        if (self::$applied) {
            return;
        }
        self::$applied = true;
        self::$defaults = self::fromConfig();
        try {
            $row = DB::first('SELECT p.settings, u.full_name FROM platform_settings p LEFT JOIN users u ON u.id = p.updated_by WHERE p.id = 1');
        } catch (PDOException) {
            self::$readFailed = true;
            // Table not migrated yet (or no database): the configuration applies unchanged.
            return;
        }
        if (!$row) {
            return;
        }
        $doc = json_decode((string) $row['settings'], true);
        self::$updatedBy = $row['full_name'] ?? null;
        self::$saved = ['sections' => [], 'savedAt' => is_array($doc['savedAt'] ?? null) ? $doc['savedAt'] : []];
        foreach ((array) ($doc['sections'] ?? []) as $section => $values) {
            if (!isset(self::SECTIONS[$section]) || !is_array($values)) {
                continue;
            }
            // Stored values were validated on save; re-check so a hand-edited row can't weaken a rule.
            [$clean, $errors] = self::validate($section, $values);
            if ($errors) {
                error_log("[platform_settings] ignoring invalid saved section {$section}: " . implode('; ', $errors));
                continue;
            }
            self::$saved['sections'][$section] = $clean;
            self::toConfig($section, $clean);
        }
    }

    /** GET /api/settings/platform → `editable` (Super Admin): values, defaults, limits, last saves. */
    public static function editable(): array
    {
        self::apply();
        $limits = [];
        foreach (self::SECTIONS as $section => [, $fields]) {
            foreach ($fields as $field => [, $type, $min, $max]) {
                if (in_array($type, ['int', 'hours'], true)) {
                    $limits[$section][$field] = ['min' => $min, 'max' => $field === 'maxFailedAttempts' ? self::maxAttemptsCap() : $max];
                }
            }
        }
        return [
            'values' => self::fromConfig(),
            'defaults' => self::$defaults ?? self::fromConfig(),
            'limits' => $limits,
            'savedAt' => array_map(static fn ($s) => (string) $s, self::$saved['savedAt'] ?? []),
            'updatedBy' => self::$updatedBy,
        ];
    }

    /** GET /api/settings/public — what the sign-in and sign-up pages need (nothing private). */
    public static function publicView(): array
    {
        self::apply();
        return [
            'platformName' => (string) Config::get('app.identity.platform_name'),
            'organizationName' => (string) Config::get('app.identity.organization_name'),
            'learnerRegistration' => (bool) Config::get('app.registration.learner', true) && !Config::get('app.maintenance.enabled', false),
            'affiliateApplications' => (bool) Config::get('app.registration.affiliate', true) && !Config::get('app.maintenance.enabled', false),
            'maintenance' => (bool) Config::get('app.maintenance.enabled', false),
            // "Forgot password" works only while email delivery is on (says nothing about any account).
            'passwordResetAvailable' => PasswordResetService::available(),
        ];
    }

    /**
     * PUT /api/settings/platform {section, value} — Super Admin only (route: auth:super_admin + csrf).
     * Every field of the section is required and validated here; unknown keys (e.g. a forged
     * userId) are ignored. Changes are audited with their old and new values.
     */
    public static function save(Request $request): array
    {
        if ($request->str('section')==='mfa') {
            return MfaService::withVerifiedFactor($request,static function() use($request): array {
                $value=$request->input('value');
                if (is_array($value) && ($value['requiredForStaff'] ?? false) && !MfaCrypto::ready()) {
                    throw new HttpException(503,'A working authenticator encryption key is required before enabling the staff policy.',null,'mfa_unavailable');
                }
                return self::saveVerified($request);
            });
        }
        return self::saveVerified($request);
    }

    private static function saveVerified(Request $request): array
    {
        self::apply();
        $section = $request->str('section');
        if (!isset(self::SECTIONS[$section])) {
            throw HttpException::validation(['section' => 'Choose a settings section.'], 'Choose a settings section.');
        }
        $value = $request->input('value');
        if (!is_array($value)) {
            throw HttpException::validation(['value' => 'Send the section\'s values.'], 'Send the section\'s values.');
        }
        [$clean, $errors] = self::validate($section, $value);
        if ($errors) {
            throw HttpException::validation($errors, reset($errors));
        }

        $before = self::fromConfig()[$section];
        $changes = [];
        foreach ($clean as $field => $new) {
            if ($before[$field] !== $new) {
                $changes[$field] = ['from' => $before[$field], 'to' => $new];
            }
        }

        DB::transaction(function () use ($request, $section, $clean, $changes): void {
            $row = DB::first('SELECT settings FROM platform_settings WHERE id = 1 FOR UPDATE');
            $doc = $row ? (array) json_decode((string) $row['settings'], true) : [];
            $doc['sections'] = (array) ($doc['sections'] ?? []);
            $doc['savedAt'] = (array) ($doc['savedAt'] ?? []);
            $doc['sections'][$section] = $clean;
            $doc['savedAt'][$section] = gmdate('Y-m-d\TH:i:s\Z');
            DB::query(
                'INSERT INTO platform_settings (id, settings, updated_by) VALUES (1, ?, ?)
                 ON DUPLICATE KEY UPDATE settings = VALUES(settings), updated_by = VALUES(updated_by)',
                [json_encode($doc, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $request->userId()],
            );
            if ($changes) {
                $labels = array_map(static fn ($f) => self::SECTIONS[$section][1][$f][4], array_keys($changes));
                ActivityLogger::log(
                    $request,
                    'settings.platform_updated',
                    'Updated platform settings — ' . self::SECTIONS[$section][0] . ': ' . implode(', ', $labels),
                    null,
                    ['section' => $section, 'changes' => $changes],
                );
            }
            self::$saved['sections'][$section] = $clean;
            self::$saved['savedAt'][$section] = $doc['savedAt'][$section];
            self::$updatedBy = (string) ($request->user['full_name'] ?? '') ?: null;
            self::toConfig($section, $clean);
        });
        return ['changed' => array_keys($changes)];
    }

    // ================================================================== internals

    /** Current values per section, read from the (possibly overridden) configuration. */
    private static function fromConfig(): array
    {
        $out = [];
        foreach (self::SECTIONS as $section => [, $fields]) {
            foreach ($fields as $field => [$key, $type]) {
                $v = Config::get($key);
                $out[$section][$field] = match ($type) {
                    'int' => (int) $v,
                    'hours' => intdiv((int) $v, 60),
                    'bool' => (bool) $v,
                    default => trim((string) ($v ?? '')),
                };
            }
        }
        return $out;
    }

    private static function toConfig(string $section, array $clean): void
    {
        foreach (self::SECTIONS[$section][1] as $field => [$key, $type]) {
            Config::set($key, $type === 'hours' ? $clean[$field] * 60 : $clean[$field]);
        }
    }

    /** The per-email limit can't exceed the per-network limit (LOGIN_MAX_ATTEMPTS_PER_IP), or it would never apply. */
    private static function maxAttemptsCap(): int
    {
        return max(3, min(20, (int) Config::get('app.login_throttle.max_per_ip', 20)));
    }

    /**
     * @param array<string, mixed> $in
     * @return array{0: array<string, mixed>, 1: array<string, string>} [clean values, field errors]
     */
    private static function validate(string $section, array $in): array
    {
        $clean = [];
        $errors = [];
        foreach (self::SECTIONS[$section][1] as $field => [, $type, $min, $max, $label]) {
            if (!array_key_exists($field, $in)) {
                $errors[$field] = "{$label} is missing.";
                continue;
            }
            $v = $in[$field];
            switch ($type) {
                case 'bool':
                    if (!is_bool($v)) {
                        $errors[$field] = "{$label} must be on or off.";
                    } else {
                        $clean[$field] = $v;
                    }
                    break;
                case 'int':
                case 'hours':
                    $max = $field === 'maxFailedAttempts' ? self::maxAttemptsCap() : $max;
                    $n = is_int($v) ? $v : (is_string($v) && preg_match('/^\d{1,6}$/', trim($v)) ? (int) trim($v) : null);
                    $unit = $type === 'hours' ? ' hours' : ($field === 'rememberDays' ? ' days' : (str_ends_with($field, 'Minutes') ? ' minutes' : ''));
                    if ($n === null) {
                        $errors[$field] = "Enter a whole number for {$label}.";
                    } elseif ($n < $min || $n > $max) {
                        $errors[$field] = "{$label} must be between {$min} and {$max}{$unit}.";
                    } else {
                        $clean[$field] = $n;
                    }
                    break;
                default:
                    if (!is_string($v)) {
                        $errors[$field] = "{$label} must be text.";
                        break;
                    }
                    $s = trim((string) preg_replace('/\s+/u', ' ', $v));
                    if (preg_match('/[\x00-\x1F\x7F<>]/u', $s)) {
                        $errors[$field] = "{$label} can't contain angle brackets or control characters.";
                    } elseif ($type === 'text' && mb_strlen($s) < $min) {
                        $errors[$field] = "Enter the {$label} ({$min}–{$max} characters).";
                    } elseif (mb_strlen($s) > $max) {
                        $errors[$field] = "Keep the {$label} under {$max} characters.";
                    } elseif ($type === 'email' && $s !== '' && Validator::email($s)) {
                        $errors[$field] = 'Enter a valid support email address.';
                    } elseif ($type === 'phone' && $s !== '' && Validator::phone($s)) {
                        $errors[$field] = "Enter a valid {$label} number, e.g. +92 300 1234567.";
                    } else {
                        $clean[$field] = $type === 'email' ? mb_strtolower($s) : $s;
                    }
            }
        }
        if (!$errors && $section === 'sessions' && $clean['idleMinutes'] > $clean['sessionHours'] * 60) {
            $errors['idleMinutes'] = 'The idle timeout can\'t be longer than the normal session.';
        }
        return [$clean, $errors];
    }
}
