<?php

declare(strict_types=1);

namespace App\Services\Enquiries;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Str;
use App\Services\SalesService;

/**
 * POST /api/public/enquiries (Stage 1.3.8): the public website's enquiry intake. No sign-in; nothing about
 * stored enquiries, people or accounts is ever returned. Checks, in order:
 *
 *   1. the endpoint is enabled and fully configured (else 503, nothing read);
 *   2. body size (413) and JSON (415 / 400);
 *   3. per-IP rate limit on every attempt (429 + Retry-After) — client IP per TRUSTED_PROXY (Request::ip);
 *   4. honeypot: a filled hidden field gets the normal "received" answer, and nothing is stored or verified;
 *   5. validation and cleaning of every field (422), including explicit consent;
 *   6. a repeated submission_id (a retried request) gets the normal answer without being stored again;
 *   7. Cloudflare Turnstile, verified on the server (403 failed check, 503 when it can't be verified);
 *   8. duplicate check (same contact and content within the window, serialised with a database lock): a
 *      duplicate gets the normal answer and only raises the stored enquiry's duplicate count;
 *   9. for a new enquiry: per-contact daily limit and an hourly ceiling for the whole site (429), then storage
 *      as a NEW, UNASSIGNED enquiry. No sales lead is created.
 *  10. Stage 1.3.11: only for a newly stored enquiry, the enquiry team (Super Admins) is notified in the platform and,
 *      where email is on, by email (EnquiryNotifications::received) — never for a duplicate, repeat or honeypot hit,
 *      and never with the visitor's own details. A notification problem never changes the visitor's answer.
 *
 * A new enquiry, a duplicate and a honeypot hit get the identical 202 answer, so the response never reveals
 * whether an enquiry, email or account already exists.
 */
final class EnquiryIntakeService
{
    public const RECEIVED = 'Thank you. We have received your enquiry and will reply soon.';
    private const UNAVAILABLE = 'Online enquiries are not available right now. Please contact us by phone or email.';

    public static function submit(Request $request): void
    {
        if (!EnquirySettings::enabled()) {
            throw new HttpException(503, self::UNAVAILABLE, null, 'enquiries_unavailable');
        }
        $problems = EnquirySettings::problems();
        if ($problems) {
            error_log('Public enquiries are enabled but not configured; missing or invalid: ' . implode(', ', $problems));
            throw new HttpException(503, self::UNAVAILABLE, null, 'enquiries_unavailable');
        }

        $request->limitBody((int) EnquirySettings::get('max_body_bytes', 16384));
        $in = $request->input();
        if (!is_array($in) || ($in !== [] && array_is_list($in))) {
            throw new HttpException(400, 'The request body is not valid JSON.', null, 'invalid_json');
        }

        $ip = $request->ip();
        $wait = EnquiryRateLimiter::hit('ip', $ip, (int) EnquirySettings::get('max_per_ip_hour', 20), 3600);
        if ($wait !== null) {
            throw new HttpException(429, 'Too many enquiries have been sent from your network. Please try again later.', null, 'too_many_requests', ['Retry-After' => (string) $wait]);
        }

        $honeypot = $in[EnquirySettings::HONEYPOT] ?? null;
        if ($honeypot !== null && $honeypot !== '') {
            return;
        }

        [$e, $errors] = EnquiryValidator::validate($in, EnquirySettings::markets());
        if ($errors) {
            throw HttpException::validation($errors, 'Please check the highlighted fields.');
        }

        if ($e['submission_id'] !== null && DB::value('SELECT 1 FROM website_enquiries WHERE submission_id = ?', [$e['submission_id']])) {
            return;
        }

        $token = $in['turnstile_token'] ?? $in['cf-turnstile-response'] ?? '';
        $check = TurnstileVerifier::verify(is_string($token) ? $token : '', $ip, $e['submission_id']);
        if ($check['result'] === TurnstileVerifier::UNAVAILABLE) {
            error_log('Turnstile verification unavailable (' . $check['reason'] . '); enquiry not stored.');
            throw new HttpException(503, "We couldn't complete the security check just now. Please try again in a few minutes.", null, 'verification_unavailable', ['Retry-After' => '60']);
        }
        if ($check['result'] !== TurnstileVerifier::OK) {
            throw new HttpException(403, "We couldn't confirm the security check. Please complete it again and resend.", null, 'verification_failed');
        }

        $id = self::store($e, $ip);
        if ($id !== null) {
            EnquiryNotifications::received($id);
        }
    }

    /** Per-contact daily limit and the site-wide hourly ceiling, for a NEW enquiry (duplicates never count). */
    private static function limitNew(array $e): void
    {
        $contactKey = $e['email'] ?? ('phone:' . (SalesService::phoneKey($e['phone']) ?? (string) $e['phone']));
        $wait = EnquiryRateLimiter::hit('contact', $contactKey, (int) EnquirySettings::get('max_per_email_day', 5), 86400);
        if ($wait !== null) {
            throw new HttpException(429, 'Several enquiries have already been sent with these contact details today. Please try again later or contact us directly.', null, 'too_many_requests', ['Retry-After' => (string) $wait]);
        }
        $recent = (int) DB::value('SELECT COUNT(*) FROM website_enquiries WHERE created_at > NOW() - INTERVAL 1 HOUR');
        if ($recent >= (int) EnquirySettings::get('max_total_hour', 500)) {
            error_log('Public enquiries: the hourly ceiling (ENQUIRY_MAX_TOTAL_PER_HOUR) was reached; enquiry refused.');
            throw new HttpException(429, 'We are receiving an unusually high number of enquiries. Please try again later.', null, 'too_many_requests', ['Retry-After' => '900']);
        }
    }

    /**
     * @param array<string, mixed> $e validated values
     * @return int|null the new enquiry's id; null for a duplicate or a repeated submission (nothing new stored)
     */
    private static function store(array $e, string $ip): ?int
    {
        $phoneKey = SalesService::phoneKey($e['phone']);
        $fingerprint = EnquirySettings::hmac('fingerprint', implode("\x1F", [
            $e['enquiry_type'], $e['market'], (string) $e['email'], (string) $phoneKey,
            mb_strtolower((string) $e['course_interest']), mb_strtolower((string) preg_replace('/\s+/u', ' ', (string) $e['message'])),
        ]));
        // One submission of the same contact + content at a time, across every PHP process.
        $lock = 'tst_enq_' . substr($fingerprint, 0, 40);
        if ((int) DB::value('SELECT GET_LOCK(?, 5)', [$lock]) !== 1) {
            throw new HttpException(503, 'Please try again in a moment.', null, 'busy', ['Retry-After' => '5']);
        }
        try {
            $window = (int) EnquirySettings::get('duplicate_window_minutes', 1440);
            $dup = DB::value('SELECT id FROM website_enquiries WHERE fingerprint = ? AND created_at > NOW() - INTERVAL ? MINUTE ORDER BY id DESC LIMIT 1', [$fingerprint, $window]);
            if ($dup) {
                DB::query('UPDATE website_enquiries SET duplicate_count = duplicate_count + 1, last_duplicate_at = ? WHERE id = ?', [DB::now(), (int) $dup]);
                return null;
            }
            self::limitNew($e);
            $now = DB::now();
            // Stage 1.3.12: which website course it names (null = not recognised: the typed name is kept, as before)
            // and, for course enquiries, whether it is an interest, a registration at a published fee or a quotation.
            $courseRef = in_array($e['enquiry_type'], ['course_interest', 'quotation'], true)
                ? WebsiteCourses::resolve($e['course_ref'] ?? null, $e['course_interest']) : null;
            $courseRequest = WebsiteCourses::requestFor($e['enquiry_type'], $courseRef, $e['currency'], $e['details']);
            try {
                DB::query(
                    'INSERT INTO website_enquiries (uuid, submission_id, enquiry_type, market, currency, language, source, source_page,
                            full_name, email, phone, phone_key, organisation, country, course_interest, website_course_ref, course_request, message, details, preferred_contact,
                            consent_at, consent_version, marketing_consent, marketing_consent_at, fingerprint, ip_hash, status)
                     VALUES (?, ?, ?, ?, ?, ?, \'website\', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, \'new\')',
                    [
                        Str::uuid(), $e['submission_id'], $e['enquiry_type'], $e['market'], $e['currency'], $e['language'], $e['source_page'],
                        $e['full_name'], $e['email'], $e['phone'], $phoneKey, $e['organisation'], $e['country'], $e['course_interest'], $courseRef, $courseRequest, $e['message'],
                        $e['details'] === null ? null : json_encode($e['details'], JSON_UNESCAPED_UNICODE), $e['preferred_contact'],
                        $now, (string) EnquirySettings::get('privacy_notice_version'), $e['marketing_consent'] ? 1 : 0, $e['marketing_consent'] ? $now : null,
                        $fingerprint, EnquirySettings::hmac('ip', $ip),
                    ],
                );
                return DB::lastId();
            } catch (\PDOException $ex) {
                // The same submission_id sent twice at once: the unique key keeps one; the other is a duplicate.
                if ($ex->getCode() === '23000' && str_contains($ex->getMessage(), 'uq_website_enquiries_submission')) {
                    return null;
                }
                throw $ex;
            }
        } finally {
            DB::value('SELECT RELEASE_LOCK(?)', [$lock]);
        }
    }
}
