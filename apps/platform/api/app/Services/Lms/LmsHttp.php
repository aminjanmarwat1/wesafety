<?php

declare(strict_types=1);

namespace App\Services\Lms;

use App\Core\Config;

/**
 * JSON over HTTPS for LMS adapters (cURL). Short timeouts so a slow LMS never holds up a payment
 * or enrollment. Errors become LmsException with a safe message: the HTTP status and the LMS's
 * own error text, never request headers or the API key.
 */
final class LmsHttp
{
    public function __construct(
        private readonly string $baseUrl,
        /** @var array<string, string> extra headers, e.g. authorization */
        private readonly array $headers,
        private readonly string $secret,
    ) {
    }

    /** @param array<string, scalar|null> $query @return array<string, mixed> */
    public function get(string $path, array $query = []): array
    {
        $q = array_filter($query, static fn ($v) => $v !== null && $v !== '');
        return $this->send('GET', $path . ($q ? '?' . http_build_query($q) : ''), null);
    }

    /** @param array<string, mixed> $body @return array<string, mixed> */
    public function post(string $path, array $body): array
    {
        return $this->send('POST', $path, $body);
    }

    /** @param array<string, mixed>|null $body @return array<string, mixed> */
    public function delete(string $path, ?array $body = null): array
    {
        return $this->send('DELETE', $path, $body);
    }

    /** @return array<string, mixed> */
    private function send(string $method, string $path, ?array $body): array
    {
        $url = rtrim($this->baseUrl, '/') . '/' . ltrim($path, '/');
        $timeout = (int) Config::get('app.lms.timeout_seconds', 10);
        $headers = ['Accept: application/json'];
        foreach ($this->headers as $k => $v) {
            $headers[] = "{$k}: {$v}";
        }
        $ch = curl_init($url);
        $opts = [
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => min(5, $timeout),
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
        ];
        if ($body !== null) {
            $headers[] = 'Content-Type: application/json';
            $opts[CURLOPT_POSTFIELDS] = json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        }
        $opts[CURLOPT_HTTPHEADER] = $headers;
        curl_setopt_array($ch, $opts);
        $raw = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $err = curl_errno($ch) ? curl_error($ch) : '';
        // > 0 once the connection (and TLS) was ready and the request was about to be sent.
        $sent = (float) curl_getinfo($ch, CURLINFO_PRETRANSFER_TIME) > 0;
        curl_close($ch);
        // Only state-changing requests can leave the LMS changed without TST knowing.
        $changing = $method !== 'GET';

        if ($raw === false) {
            $message = $this->safe('The LMS could not be reached' . ($err !== '' ? ": {$err}" : '.'));
            // Failed before anything was sent (DNS, refused, TLS): definite. After sending: unknown outcome.
            throw $changing && $sent ? LmsException::ambiguous($message . ' The request may have reached the LMS.') : new LmsException($message);
        }
        $json = json_decode((string) $raw, true);
        if ($status === 401 || $status === 403) {
            throw new LmsException('The LMS refused the API key (HTTP ' . $status . ').');
        }
        if ($status >= 400) {
            $msg = is_array($json) ? (string) ($json['message'] ?? $json['error'] ?? '') : '';
            $message = $this->safe("The LMS answered HTTP {$status}" . ($msg !== '' ? ": {$msg}" : '.'));
            // 4xx (incl. 429 rate limit) means the request was not applied; a 5xx may have been.
            throw $changing && $status >= 500 ? LmsException::ambiguous($message) : new LmsException($message);
        }
        if (!is_array($json)) {
            $message = "The LMS sent a response that isn't JSON (HTTP {$status}).";
            throw $changing ? LmsException::ambiguous($message) : new LmsException($message);
        }
        return $json;
    }

    /** Never let the secret travel inside an error message. */
    private function safe(string $message): string
    {
        $m = $this->secret !== '' ? str_replace($this->secret, '[redacted]', $message) : $message;
        return mb_substr($m, 0, 250);
    }
}
