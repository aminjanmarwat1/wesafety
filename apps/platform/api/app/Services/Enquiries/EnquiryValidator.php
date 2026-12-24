<?php

declare(strict_types=1);

namespace App\Services\Enquiries;

/**
 * Validates and cleans a public enquiry body (Stage 1.3.8). Pure: no database, no configuration reads (the
 * markets are passed in), so it is unit-tested directly (tests/enquiry-foundation.test.php).
 *
 * Every field is checked on the server whatever the website sends: only the fields below are kept (anything
 * else is dropped, so no extra personal data is stored), control and invisible formatting characters are
 * removed, lengths are capped, single-line fields are collapsed to one line, and names may not contain markup
 * or links. Error messages never repeat what was submitted.
 */
final class EnquiryValidator
{
    /** Optional per-form details: the only extra keys kept for each form (short text; 'seats' is a number). */
    public const DETAILS = [
        'contact' => ['role', 'service'],
        'course_interest' => ['month', 'location', 'format'],
        'quotation' => ['format', 'preferred_date', 'seats', 'payment_method'],
        'callback' => ['preferred_time'],
        'consultant' => ['role', 'location', 'specialism', 'experience', 'availability'],
        'partner' => ['role', 'location', 'audience', 'market'],
        'careers_candidate' => ['role', 'location', 'experience'],
        'careers_employer' => ['role', 'location', 'company_size'],
        'careers_expert' => ['role', 'location', 'specialism', 'experience'],
    ];

    public const MAX_MESSAGE = 2000;
    public const MAX_DETAIL = 120;

    /**
     * @param array<string, mixed> $in      the decoded JSON body
     * @param array<string, array<string, mixed>> $markets config 'enquiries.markets'
     * @return array{0: array<string, mixed>, 1: array<string, string>} [clean values, errors by field]
     */
    public static function validate(array $in, array $markets): array
    {
        $e = [];
        $out = [];

        // Optional client-generated idempotency key (a UUID v4), so a retried request is never stored twice.
        $sid = is_string($in['submission_id'] ?? null) ? strtolower(trim($in['submission_id'])) : '';
        if (($in['submission_id'] ?? null) !== null && $in['submission_id'] !== '' && !preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/', $sid)) {
            $e['submission_id'] = 'The form reference is invalid. Reload the page and try again.';
        }
        $out['submission_id'] = $sid !== '' && !isset($e['submission_id']) ? $sid : null;

        $type = self::line($in['enquiry_type'] ?? null);
        if (!isset(EnquirySettings::TYPES[$type])) {
            $e['enquiry_type'] = 'Choose the type of enquiry.';
        }
        $out['enquiry_type'] = $type;

        $market = strtolower(self::line($in['market'] ?? null));
        if (!isset($markets[$market])) {
            $e['market'] = 'Choose a valid market.';
        }
        $out['market'] = $market;
        $m = $markets[$market] ?? null;

        $currency = strtoupper(self::line($in['currency'] ?? null));
        if ($m !== null) {
            if ($currency === '') {
                $currency = (string) $m['default_currency'];
            } elseif (!in_array($currency, (array) $m['currencies'], true)) {
                $e['currency'] = 'Choose a currency offered for this market.';
            }
        }
        $out['currency'] = $currency;

        $language = strtolower(self::line($in['language'] ?? null));
        if ($language === '' && $m !== null) {
            $language = (string) $m['default_language'];
        }
        if (!in_array($language, EnquirySettings::LANGUAGES, true)) {
            $e['language'] = 'Choose a valid language.';
        }
        $out['language'] = $language;

        // Same-site page path only (no other site, no query string: it may carry tracking or personal data).
        $page = self::line($in['source_page'] ?? null);
        $path = $page === '' ? '' : (string) parse_url($page, PHP_URL_PATH);
        if ($page !== '' && (!str_starts_with($page, '/') || str_starts_with($page, '//') || !preg_match('#^/[A-Za-z0-9/_.~%-]*$#', $path) || strlen($path) > 255)) {
            $e['source_page'] = 'The page reference is invalid.';
        }
        $out['source_page'] = $page !== '' && !isset($e['source_page']) ? $path : null;

        $name = self::line($in['full_name'] ?? null);
        if ($name === '') {
            $e['full_name'] = 'Enter your name.';
        } elseif (mb_strlen($name) < 2 || mb_strlen($name) > 120) {
            $e['full_name'] = 'Enter a name between 2 and 120 characters.';
        } elseif (!preg_match('/\p{L}/u', $name) || preg_match('/[<>{}\\\\]|:\/\/|www\./i', $name)) {
            $e['full_name'] = 'Enter your name without links or special symbols.';
        }
        $out['full_name'] = $name;

        $email = strtolower(self::line($in['email'] ?? null));
        if ($email !== '' && (mb_strlen($email) > 190 || filter_var($email, FILTER_VALIDATE_EMAIL) === false)) {
            $e['email'] = 'Enter a valid email address.';
        }
        $out['email'] = $email !== '' ? $email : null;

        $phone = self::line($in['phone'] ?? null);
        $digits = strlen((string) preg_replace('/\D/', '', $phone));
        if ($phone !== '' && (!preg_match('/^\+?[0-9(][0-9 ().-]{5,28}$/', $phone) || $digits < 7 || $digits > 15)) {
            $e['phone'] = 'Enter a valid phone number, with the country code.';
        }
        $out['phone'] = $phone !== '' ? $phone : null;

        if ($email === '' && $phone === '' && !isset($e['email'])) {
            $e['email'] = 'Enter an email address or a phone number so we can reply.';
        }
        if ($type === 'callback' && $phone === '' && !isset($e['phone'])) {
            $e['phone'] = 'Enter the phone number we should call.';
        }

        $org = self::line($in['organisation'] ?? null);
        if (mb_strlen($org) > 150 || preg_match('/[<>{}]/', $org)) {
            $e['organisation'] = 'Enter an organisation name under 150 characters, without special symbols.';
        }
        $out['organisation'] = $org !== '' ? $org : null;

        $country = strtoupper(self::line($in['country'] ?? null));
        if ($country !== '' && !preg_match('/^[A-Z]{2}$/', $country)) {
            $e['country'] = 'Choose a valid country.';
        }
        $out['country'] = $country !== '' ? $country : null;

        $course = self::line($in['course_interest'] ?? null);
        if (mb_strlen($course) > 150 || preg_match('/[<>{}]/', $course)) {
            $e['course_interest'] = 'Enter the course name under 150 characters.';
        } elseif ($course === '' && in_array($type, ['course_interest', 'quotation'], true)) {
            $e['course_interest'] = 'Choose the course you are interested in.';
        }
        $out['course_interest'] = $course !== '' ? $course : null;

        // Stage 1.3.12: the website's own reference for the course ("global-…" / "training:…"), for course enquiries
        // only. Optional metadata: a missing or malformed reference never blocks the enquiry (the course is then
        // recognised from its title, or kept as typed), so it is dropped instead of reported.
        $ref = strtolower(self::line($in['course_ref'] ?? null));
        $out['course_ref'] = in_array($type, ['course_interest', 'quotation'], true) && preg_match(WebsiteCourses::REF, $ref) ? $ref : null;

        $message = self::block($in['message'] ?? null);
        if (mb_strlen($message) > self::MAX_MESSAGE) {
            $e['message'] = 'Keep the message under ' . self::MAX_MESSAGE . ' characters.';
        } elseif ($message === '' && $type === 'contact') {
            $e['message'] = 'Tell us how we can help.';
        }
        $out['message'] = $message !== '' ? $message : null;

        $contact = strtolower(self::line($in['preferred_contact'] ?? null));
        if ($contact !== '' && !in_array($contact, EnquirySettings::CONTACT_METHODS, true)) {
            $e['preferred_contact'] = 'Choose how we should contact you.';
        }
        $out['preferred_contact'] = $contact !== '' ? $contact : null;

        // Explicit consent to use the details for this enquiry: must be exactly true (not "yes", not 1).
        if (($in['consent'] ?? null) !== true) {
            $e['consent'] = 'Please agree to the privacy notice so we can answer your enquiry.';
        }
        // Marketing consent is separate and optional: absent or false means no.
        $mk = $in['marketing_consent'] ?? false;
        if (!is_bool($mk)) {
            $e['marketing_consent'] = 'Marketing consent must be yes or no.';
        }
        $out['marketing_consent'] = $mk === true;

        [$details, $detailErrors] = self::details($in['details'] ?? null, $type);
        $e += $detailErrors;
        $out['details'] = $details;

        return [$out, $e];
    }

    /**
     * @return array{0: array<string, string|int>|null, 1: array<string, string>}
     */
    private static function details(mixed $raw, string $type): array
    {
        if ($raw === null || $raw === []) {
            return [null, []];
        }
        if (!is_array($raw) || array_is_list($raw)) {
            return [null, ['details' => 'The additional details are invalid.']];
        }
        $out = [];
        foreach (self::DETAILS[$type] ?? [] as $key) {
            if (!array_key_exists($key, $raw)) {
                continue;
            }
            if ($key === 'seats') {
                $n = $raw[$key];
                if (!is_int($n) && !(is_string($n) && ctype_digit($n))) {
                    return [null, ['details' => 'Enter the number of seats as a number.']];
                }
                if ((int) $n < 1 || (int) $n > 1000) {
                    return [null, ['details' => 'Enter between 1 and 1000 seats.']];
                }
                $out[$key] = (int) $n;
                continue;
            }
            $v = self::line($raw[$key]);
            if (mb_strlen($v) > self::MAX_DETAIL || preg_match('/[<>{}]/', $v)) {
                return [null, ['details' => 'Keep each additional detail under ' . self::MAX_DETAIL . ' characters, without special symbols.']];
            }
            if ($v !== '') {
                $out[$key] = $v;
            }
        }
        return [$out ?: null, []];
    }

    /** One line of text: strings and numbers only, invisible characters removed, whitespace collapsed. */
    public static function line(mixed $v): string
    {
        if (!is_string($v) && !is_int($v) && !is_float($v)) {
            return '';
        }
        $s = self::stripInvisible((string) $v);
        return trim((string) preg_replace('/\s+/u', ' ', $s));
    }

    /** Multi-line text: line breaks kept (at most one blank line in a row), other control characters removed. */
    public static function block(mixed $v): string
    {
        if (!is_string($v)) {
            return '';
        }
        $s = str_replace(["\r\n", "\r", "\t"], ["\n", "\n", ' '], $v);
        $s = self::stripInvisible($s, true);
        $s = (string) preg_replace('/[ \t\x{00A0}]+/u', ' ', $s);
        $s = (string) preg_replace('/ *\n */', "\n", $s);
        $s = (string) preg_replace('/\n{3,}/', "\n\n", $s);
        return trim($s);
    }

    /** Removes C0/C1 control characters and invisible direction/format characters (used to disguise text). */
    private static function stripInvisible(string $s, bool $keepNewlines = false): string
    {
        $s = (string) preg_replace($keepNewlines ? '/[\x00-\x09\x0B-\x1F\x7F]/' : '/[\x00-\x1F\x7F]/', $keepNewlines ? '' : ' ', $s);
        return (string) preg_replace('/[\x{0080}-\x{009F}\x{200B}-\x{200F}\x{202A}-\x{202E}\x{2060}-\x{2064}\x{2066}-\x{2069}\x{FEFF}]/u', '', $s);
    }
}
