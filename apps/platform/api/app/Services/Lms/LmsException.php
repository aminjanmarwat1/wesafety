<?php

declare(strict_types=1);

namespace App\Services\Lms;

/**
 * A failed LMS call. The message is safe to store and show to staff: adapters build it from the
 * HTTP status and the LMS's own error text — never from request headers, the API key or tokens.
 *
 * `ambiguous` is true when a state-changing request may have reached the LMS and been applied even
 * though no confirmation came back (a timeout after the request was sent, a 5xx answer, a reply
 * without the expected confirmation). Such a request must not be blindly sent again.
 */
final class LmsException extends \RuntimeException
{
    public bool $ambiguous = false;

    public static function notSupported(string $operation): self
    {
        return new self("The LMS adapter doesn't support \"{$operation}\".");
    }

    public static function ambiguous(string $message): self
    {
        $e = new self($message);
        $e->ambiguous = true;
        return $e;
    }
}
