<?php

declare(strict_types=1);

namespace App\Core;

use RuntimeException;

/** An error that's safe to show: becomes {success:false, message, errors?, code?} with its status. */
class HttpException extends RuntimeException
{
    /**
     * @param array<string, string>|null $errors field => message
     * @param array<string, string> $headers
     */
    public function __construct(
        public readonly int $status,
        string $message,
        public readonly ?array $errors = null,
        public readonly ?string $errorCode = null,
        public readonly array $headers = [],
    ) {
        parent::__construct($message, $status);
    }

    public static function validation(array $errors, string $message = 'Please correct the highlighted fields.'): self
    {
        return new self(422, $message, $errors, 'validation_failed');
    }

    public static function unauthorized(string $message = 'Please sign in to continue.'): self
    {
        return new self(401, $message, null, 'unauthenticated');
    }

    public static function forbidden(string $message = "You don't have permission to do that."): self
    {
        return new self(403, $message, null, 'forbidden');
    }

    public static function notFound(string $message = 'Not found.'): self
    {
        return new self(404, $message, null, 'not_found');
    }
}
