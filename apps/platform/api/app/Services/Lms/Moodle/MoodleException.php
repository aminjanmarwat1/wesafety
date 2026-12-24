<?php

declare(strict_types=1);

namespace App\Services\Lms\Moodle;

/**
 * A failed Moodle web-service call (Stage L1). The message is safe to store and show to a Super Admin: it never
 * contains the token, a response body, Moodle's `debuginfo` or an email address.
 *
 * kind:
 *   auth       Moodle refused the token or its account (invalidtoken, accessexception, ...): stop and re-test
 *   config     the site or the token's account is not set up for this (missing capability, no manual enrolment)
 *   invalid    Moodle rejected the parameters (invalidparameter)
 *   remote     any other Moodle error, an HTTP error status, or a 5xx on a read
 *   response   the answer was not what a Moodle REST call returns (not JSON, wrong shape, too large)
 *   transport  the site could not be reached, or a read timed out
 *   refused    this build refused to send the call at all (forbidden function, no URL, switch off)
 *
 * ambiguous: a state-changing call may have reached Moodle and been applied without a confirmation (a timeout after
 * sending, a 5xx, an unreadable answer). It must not be blindly sent again (see LmsOperationLedger).
 *
 * reason (Stage L2, optional): what went wrong below the Moodle layer, for the connection checks —
 *   tls, timeout, dns, connect, network, too_large, request_too_large, redirect, webservices_disabled,
 *   http_refused, http_error, not_found, not_json, bad_shape.
 */
final class MoodleException extends \RuntimeException
{
    public const AUTH = 'auth';
    public const CONFIG = 'config';
    public const INVALID = 'invalid';
    public const REMOTE = 'remote';
    public const RESPONSE = 'response';
    public const TRANSPORT = 'transport';
    public const REFUSED = 'refused';

    public function __construct(
        string $message,
        public readonly string $kind,
        public readonly bool $ambiguous = false,
        public readonly ?string $errorcode = null,
        public readonly ?int $httpStatus = null,
        public readonly ?string $reason = null,
    ) {
        parent::__construct($message);
    }

    /** A definite failure that an automatic retry may repeat (nothing was applied, nothing needs a person). */
    public function retryable(): bool
    {
        return !$this->ambiguous && in_array($this->kind, [self::TRANSPORT, self::REMOTE], true);
    }
}
