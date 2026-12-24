<?php

declare(strict_types=1);

namespace App\Services\Enquiries;

use App\Core\Config;

/**
 * Website enquiry settings (config/app.php 'enquiries', Stage 1.3.8) and the shared constants of the intake,
 * staff and retention code.
 */
final class EnquirySettings
{
    /** The website's enquiry forms (docs/architecture/PHASE_1_3_7_AUDIT_REPORT.md §4.1), plus a callback request. */
    public const TYPES = [
        'contact' => 'Contact / general enquiry',
        'course_interest' => 'Course interest',
        'quotation' => 'Course registration / quotation',
        'callback' => 'Callback request',
        'consultant' => 'Become a consultant',
        'partner' => 'Become a partner',
        'careers_candidate' => 'HSE careers: candidate',
        'careers_employer' => 'HSE careers: employer',
        'careers_expert' => 'HSE careers: expert',
    ];

    public const STATUSES = ['new', 'assigned', 'closed', 'spam'];
    public const LANGUAGES = ['vi', 'en'];
    public const CONTACT_METHODS = ['email', 'phone', 'whatsapp', 'zalo'];

    /** The hidden honeypot field: people never see or fill it. */
    public const HONEYPOT = 'website';

    public static function get(string $key, mixed $default = null): mixed
    {
        return Config::get("app.enquiries.{$key}", $default);
    }

    public static function enabled(): bool
    {
        return (bool) self::get('enabled', false);
    }

    /**
     * What stops the public endpoint from accepting enquiries although it is enabled: setting NAMES only,
     * never their values. The endpoint answers 503 while this is not empty.
     *
     * @return list<string>
     */
    public static function problems(): array
    {
        $missing = [];
        if (strlen((string) self::get('hash_key', '')) < 32) {
            $missing[] = 'ENQUIRY_HASH_KEY';
        }
        if (!preg_match('/^[A-Za-z0-9._-]{1,40}$/', (string) self::get('privacy_notice_version', ''))) {
            $missing[] = 'ENQUIRY_PRIVACY_NOTICE_VERSION';
        }
        if ((string) self::get('turnstile.secret', '') === '') {
            $missing[] = 'TURNSTILE_SECRET_KEY';
        }
        if (!self::get('turnstile.allowed_hostnames', [])) {
            $missing[] = 'TURNSTILE_ALLOWED_HOSTNAMES';
        }
        if (!self::markets()) {
            $missing[] = 'enquiries.markets';
        }
        return $missing;
    }

    /**
     * Stage 1.3.11 added timezone, email_language and notify (staff notifications only; never sent to the website).
     * @return array<string, array{label: string, currencies: list<string>, default_currency: string, default_language: string, timezone?: string, email_language?: string, notify?: list<string>}>
     */
    public static function markets(): array
    {
        return (array) self::get('markets', []);
    }

    public static function marketLabel(string $market): string
    {
        return (string) (self::markets()[$market]['label'] ?? strtoupper($market));
    }

    /**
     * Stage 1.3.10: what the public website needs to show its enquiry forms (GET /api/public/enquiries/config).
     * Only public values: whether online enquiries are accepted (enabled, fully configured AND a usable Turnstile
     * site key, since the forms cannot be sent without the widget), and — only then — the site key (public by
     * Cloudflare's design), the widget action, the privacy-notice version recorded with each consent and the
     * message limit. Never a secret, never which setting is missing.
     *
     * @return array<string, mixed>
     */
    public static function publicConfig(): array
    {
        $siteKey = (string) self::get('turnstile.site_key', '');
        $siteKeyOk = (bool) preg_match('/^[A-Za-z0-9_-]{10,100}$/', $siteKey);
        $accepting = self::enabled() && self::problems() === [] && $siteKeyOk;
        $markets = [];
        foreach (self::markets() as $key => $m) {
            $markets[$key] = [
                'label' => (string) $m['label'],
                'currencies' => array_values((array) $m['currencies']),
                'defaultCurrency' => (string) $m['default_currency'],
                'defaultLanguage' => (string) $m['default_language'],
            ];
        }
        $out = ['accepting' => $accepting, 'markets' => $markets];
        if ($accepting) {
            $out['turnstile'] = ['siteKey' => $siteKey, 'action' => (string) self::get('turnstile.expected_action', 'enquiry')];
            $out['privacyNoticeVersion'] = (string) self::get('privacy_notice_version', '');
            $out['maxMessage'] = EnquiryValidator::MAX_MESSAGE;
        }
        return $out;
    }

    /** Keyed hash (ENQUIRY_HASH_KEY) for IP hashes, duplicate fingerprints and rate-limit keys. */
    public static function hmac(string $purpose, string $value): string
    {
        return hash_hmac('sha256', $purpose . '|' . $value, (string) self::get('hash_key', ''));
    }

    public static function number(int $id): string
    {
        return sprintf('ENQ-%05d', $id);
    }
}
