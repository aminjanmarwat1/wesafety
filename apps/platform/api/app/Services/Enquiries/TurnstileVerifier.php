<?php

declare(strict_types=1);

namespace App\Services\Enquiries;

use App\Core\Config;

/**
 * Server-side Cloudflare Turnstile verification (Stage 1.3.8). The website widget gives the visitor a
 * single-use token; the API sends it, with the secret key, to Cloudflare's siteverify endpoint and accepts
 * the enquiry only if Cloudflare says it is valid, was solved on one of our hostnames, and was issued for the
 * enquiry action. It fails CLOSED: no answer, an error or an unreadable answer means no enquiry is stored.
 *
 * The token, the secret and the visitor's IP are never logged. The siteverify URL can be pointed at a local
 * fake only in automated tests (APP_ENV testing or local), like the mock LMS provider.
 */
final class TurnstileVerifier
{
    public const OFFICIAL_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
    /** Cloudflare's documented maximum token length. */
    public const MAX_TOKEN_LENGTH = 2048;

    public const OK = 'ok';
    /** The visitor's check failed (missing, invalid, expired, reused, wrong site or action): ask them to retry. */
    public const FAILED = 'failed';
    /** We could not verify (network, Cloudflare error, our secret refused): fail closed, retry later. */
    public const UNAVAILABLE = 'unavailable';

    public static function verifyUrl(): string
    {
        $override = trim((string) Config::get('app.enquiries.turnstile.verify_url', ''));
        if ($override !== '' && in_array(Config::get('app.env', 'production'), ['testing', 'local'], true)) {
            return $override;
        }
        return self::OFFICIAL_URL;
    }

    /**
     * @return array{result: string, reason: string} reason: a short code for the server log (never a secret)
     */
    public static function verify(string $token, string $remoteIp, ?string $idempotencyKey): array
    {
        if ($token === '' || strlen($token) > self::MAX_TOKEN_LENGTH) {
            return ['result' => self::FAILED, 'reason' => 'missing-or-oversized-token'];
        }
        $fields = ['secret' => (string) Config::get('app.enquiries.turnstile.secret', ''), 'response' => $token];
        if (filter_var($remoteIp, FILTER_VALIDATE_IP) !== false) {
            $fields['remoteip'] = $remoteIp;
        }
        if ($idempotencyKey !== null && $idempotencyKey !== '') {
            // Lets a retried request (same token, same key) be re-verified instead of failing as "duplicate".
            $fields['idempotency_key'] = $idempotencyKey;
        }
        $timeout = (int) Config::get('app.enquiries.turnstile.timeout_seconds', 5);
        $ch = curl_init(self::verifyUrl());
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => http_build_query($fields),
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => min(3, $timeout),
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP,
            CURLOPT_HTTPHEADER => ['Accept: application/json', 'Content-Type: application/x-www-form-urlencoded'],
        ]);
        $raw = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $errno = curl_errno($ch);
        curl_close($ch);

        if ($raw === false || $errno !== 0) {
            return ['result' => self::UNAVAILABLE, 'reason' => 'network-error-' . $errno];
        }
        if ($status !== 200) {
            return ['result' => self::UNAVAILABLE, 'reason' => 'http-' . $status];
        }
        $answer = json_decode((string) $raw, true);
        if (!is_array($answer) || !array_key_exists('success', $answer)) {
            return ['result' => self::UNAVAILABLE, 'reason' => 'unreadable-answer'];
        }
        if ($answer['success'] !== true) {
            $codes = array_values(array_filter((array) ($answer['error-codes'] ?? []), static fn ($c) => is_string($c) && preg_match('/^[a-z0-9-]{1,40}$/', $c)));
            // Our own secret refused, or Cloudflare's internal error: not the visitor's fault.
            $ours = array_intersect($codes, ['missing-input-secret', 'invalid-input-secret', 'internal-error']);
            return ['result' => $ours ? self::UNAVAILABLE : self::FAILED, 'reason' => 'siteverify:' . (implode(',', array_slice($codes, 0, 3)) ?: 'unsuccessful')];
        }
        $hostnames = (array) Config::get('app.enquiries.turnstile.allowed_hostnames', []);
        if (!in_array(strtolower((string) ($answer['hostname'] ?? '')), $hostnames, true)) {
            return ['result' => self::FAILED, 'reason' => 'hostname-not-allowed'];
        }
        $action = (string) Config::get('app.enquiries.turnstile.expected_action', '');
        if ($action !== '' && (string) ($answer['action'] ?? '') !== $action) {
            return ['result' => self::FAILED, 'reason' => 'action-mismatch'];
        }
        return ['result' => self::OK, 'reason' => 'ok'];
    }
}
