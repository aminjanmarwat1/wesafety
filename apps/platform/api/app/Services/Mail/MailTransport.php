<?php

declare(strict_types=1);

namespace App\Services\Mail;

/** Injection seam for isolated tests; production uses SmtpTransport. */
interface MailTransport
{
    public function send(array $message): array;
}
