<?php

declare(strict_types=1);

namespace App\Services\Mail;

use PHPMailer\PHPMailer\SMTP;

/** DATA failure without a definitive rejection may mean the server accepted the message. */
final class TrackedSmtp extends SMTP
{
    public bool $dataAttempted = false;

    public function data($msg_data)
    {
        $this->dataAttempted = true;
        return parent::data($msg_data);
    }
}
