<?php

declare(strict_types=1);

namespace App\Services\Lms\Moodle;

/**
 * cURL transport for Moodle REST: form-encoded POST (the token travels only in the body), TLS verification on
 * (peer and host name, TLS 1.2 or newer), no redirects, short connect and total timeouts, answers larger than 2 MB
 * refused. Request size is limited by MoodleClient before anything is sent.
 */
final class CurlMoodleTransport implements MoodleTransport
{
    public const MAX_BYTES = 2_000_000;

    public function post(string $url, string $formBody, int $timeoutSeconds): MoodleRawResponse
    {
        $started = microtime(true);
        $ch = curl_init($url);
        $buffer = '';
        $tooLarge = false;
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $formBody,
            CURLOPT_HTTPHEADER => ['Content-Type: application/x-www-form-urlencoded', 'Accept: application/json', 'Expect:'],
            CURLOPT_USERAGENT => 'TST-Platform-LMS/1',
            CURLOPT_RETURNTRANSFER => false,
            CURLOPT_WRITEFUNCTION => static function ($ch, string $chunk) use (&$buffer, &$tooLarge): int {
                if (strlen($buffer) + strlen($chunk) > self::MAX_BYTES) {
                    $tooLarge = true;
                    return 0; // abort the transfer
                }
                $buffer .= $chunk;
                return strlen($chunk);
            },
            CURLOPT_CONNECTTIMEOUT => min(5, $timeoutSeconds),
            CURLOPT_TIMEOUT => $timeoutSeconds,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_MAXREDIRS => 0,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_SSLVERSION => CURL_SSLVERSION_TLSv1_2,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP,
        ]);
        $ok = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $sent = (float) curl_getinfo($ch, CURLINFO_PRETRANSFER_TIME) > 0;
        $errno = curl_errno($ch);
        $error = $errno ? curl_error($ch) : '';
        curl_close($ch);
        $ms = (int) round((microtime(true) - $started) * 1000);
        if ($tooLarge) {
            return new MoodleRawResponse($status, null, $sent, 'The answer was larger than ' . self::MAX_BYTES . ' bytes.', $ms, MoodleRawResponse::TOO_LARGE);
        }
        return new MoodleRawResponse($status, $ok === false ? null : $buffer, $sent, $error, $ms, $errno);
    }
}
