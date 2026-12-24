<?php

declare(strict_types=1);

namespace App\Services\Lms\Moodle;

/**
 * What the transport saw. `body` is null when no complete answer arrived; `sent` is true once the connection (and
 * TLS) was ready and the request was about to be sent — a failure after that may have reached Moodle.
 * `errno` is the cURL error number (0 = none; TOO_LARGE = the answer exceeded the size limit), so the client can say
 * whether a failure was a TLS, DNS, connection or timeout problem (Stage L2).
 */
final class MoodleRawResponse
{
    public const TOO_LARGE = -2;

    public function __construct(
        public readonly int $status,
        public readonly ?string $body,
        public readonly bool $sent,
        public readonly string $error = '',
        public readonly int $durationMs = 0,
        public readonly int $errno = 0,
    ) {
    }
}
