<?php

declare(strict_types=1);

namespace App\Services\Mail;

use App\Core\Config;
use App\Helpers\Str;
use PHPMailer\PHPMailer\PHPMailer;
use PHPMailer\PHPMailer\SMTP;

/**
 * SMTP delivery through the vendored PHPMailer (api/lib/PHPMailer). Certificates are always verified
 * (peer and host name, no self-signed certificates); MAIL_CA_FILE can add a private CA but never turns
 * verification off. No debug output is produced, so credentials and server conversations are never
 * printed or logged. Every failure comes back as a safe category + message — the raw server text
 * (which can echo a username) never leaves this class.
 *
 * "Sent" means the SMTP server accepted the message for delivery; it does not prove it reached the
 * recipient's inbox.
 */
final class SmtpTransport implements MailTransport
{
    /** @param array<string, mixed> $s mail settings row with the decrypted password under 'password' */
    public function __construct(private array $s)
    {
    }

    /** Connects (and authenticates, if configured) without sending anything. */
    public function testConnection(): array
    {
        return $this->run(function (PHPMailer $m): array {
            if (!$m->smtpConnect()) {
                throw new \RuntimeException('connect');
            }
            $m->smtpClose();
            return ['ok' => true];
        });
    }

    /**
     * @param array{to: string, toName?: string, subject: string, html: string, text: string} $message
     * @return array{ok: bool, messageId?: string, category?: string, message?: string, permanent?: bool, code?: int|null}
     */
    public function send(array $message): array
    {
        return $this->run(function (PHPMailer $m) use ($message): array {
            $m->setFrom((string) $this->s['from_email'], (string) ($this->s['from_name'] ?? ''), false);
            if (!empty($this->s['reply_to'])) {
                $m->addReplyTo((string) $this->s['reply_to']);
            }
            $m->addAddress($message['to'], $message['toName'] ?? '');
            $m->Subject = $message['subject'];
            $m->isHTML(true);
            $m->Body = $message['html'];
            $m->AltBody = $message['text'];
            $host = (string) (parse_url((string) Config::get('app.mail.frontend_url', ''), PHP_URL_HOST) ?: 'localhost');
            $m->MessageID = '<' . ($message['id'] ?? Str::uuid()) . '@' . $host . '>';
            $m->send();
            return ['ok' => true, 'messageId' => $m->getLastMessageID()];
        });
    }

    /** Builds the mailer, runs $fn, and turns any failure into a safe result. */
    private function run(callable $fn): array
    {
        $m = new PHPMailer(true);
        $tracked = new TrackedSmtp();
        $m->setSMTPInstance($tracked);
        $m->isSMTP();
        $m->SMTPDebug = SMTP::DEBUG_OFF;
        $m->Debugoutput = static function (): void {
        };
        $m->Host = (string) $this->s['host'];
        $m->Port = (int) $this->s['port'];
        $m->Timeout = (int) Config::get('app.mail.timeout_seconds', 15);
        // PHPMailer's SMTP response loop has its own 300-second limit; bound both clocks.
        $tracked->Timeout = $m->Timeout;
        $tracked->Timelimit = $m->Timeout;
        $m->CharSet = PHPMailer::CHARSET_UTF8;
        $m->XMailer = ' ';
        $m->Hostname = (string) (parse_url((string) Config::get('app.mail.frontend_url', ''), PHP_URL_HOST) ?: 'localhost');
        $enc = (string) $this->s['encryption'];
        if ($enc === 'ssl') {
            $m->SMTPSecure = PHPMailer::ENCRYPTION_SMTPS;
        } elseif ($enc === 'starttls') {
            $m->SMTPSecure = PHPMailer::ENCRYPTION_STARTTLS;
        } else {
            // Unencrypted is only allowed to a relay on this machine (see MailSettingsService).
            $m->SMTPSecure = '';
            $m->SMTPAutoTLS = false;
        }
        $ssl = ['verify_peer' => true, 'verify_peer_name' => true, 'allow_self_signed' => false];
        $ca = trim((string) Config::get('app.mail.ca_file', ''));
        if ($ca !== '' && is_file($ca)) {
            $ssl['cafile'] = $ca;
        }
        $m->SMTPOptions = ['ssl' => $ssl];
        $m->SMTPAuth = (bool) $this->s['auth'];
        if ($m->SMTPAuth) {
            $m->Username = (string) ($this->s['username'] ?? '');
            $m->Password = (string) ($this->s['password'] ?? '');
        }

        $warnings = [];
        set_error_handler(static function (int $no, string $msg) use (&$warnings): bool {
            $warnings[] = $msg;
            return true;
        });
        try {
            return $fn($m);
        } catch (\Throwable $e) {
            $smtp = $m->getSMTPInstance()->getError();
            $text = strtolower(implode(' ', array_filter([
                $e->getMessage(), $m->ErrorInfo, (string) ($smtp['error'] ?? ''), (string) ($smtp['detail'] ?? ''), implode(' ', $warnings),
            ])));
            $code = isset($smtp['smtp_code']) && is_numeric($smtp['smtp_code']) ? (int) $smtp['smtp_code'] : null;
            // Only real SMTP reply codes count (an OS socket error such as 10061 can land here too).
            if ($code !== null && ($code < 200 || $code > 599)) {
                $code = null;
            }
            if ($code === null && preg_match('/\b([45]\d\d)\b/', (string) $m->ErrorInfo, $mm)) {
                $code = (int) $mm[1];
            }
            if ($tracked->dataAttempted && ($code === null || $code < 400)) {
                return ['ok' => false, 'category' => 'delivery_unknown', 'message' => 'SMTP acceptance could not be confirmed. Review relay logs; automatic resend is suppressed.', 'permanent' => true];
            }
            return self::classify($text, $code);
        } finally {
            restore_error_handler();
            try {
                $m->smtpClose();
            } catch (\Throwable) {
                // already closed
            }
            // Don't keep the password around in the mailer object.
            $m->Password = '';
        }
    }

    /** @return array{ok: false, category: string, message: string, permanent: bool, code: int|null} */
    private static function classify(string $text, ?int $code): array
    {
        $suffix = $code ? " (server code {$code})" : '';
        [$category, $message, $permanent] = match (true) {
            str_contains($text, 'certificate') || str_contains($text, 'ssl operation') || str_contains($text, 'crypto')
                || str_contains($text, 'starttls') || str_contains($text, 'tls') => ['tls', 'The secure connection failed — the server\'s certificate could not be verified, or it doesn\'t support the chosen encryption.', false],
            str_contains($text, 'authenticate') || $code === 535 || $code === 534 || $code === 530 => ['auth', 'The mail server rejected the username or password' . $suffix . '.', false],
            str_contains($text, 'recipients failed') || str_contains($text, 'recipient') && $code !== null && $code >= 500
                => ['recipient', 'The mail server refused this recipient address' . $suffix . '.', true],
            str_contains($text, 'data not accepted') || ($code !== null && $code >= 500) => ['rejected', 'The mail server rejected the message' . $suffix . '.', $code !== null && $code >= 500],
            $code !== null && $code >= 400 => ['deferred', 'The mail server asked to try again later' . $suffix . '.', false],
            str_contains($text, 'timed out') || str_contains($text, 'timeout') => ['timeout', 'The mail server didn\'t answer in time.', false],
            str_contains($text, 'connect') || str_contains($text, 'refused') || str_contains($text, 'getaddrinfo') || str_contains($text, 'resolve')
                => ['connect', 'Couldn\'t connect to the mail server — check the host and port.', false],
            str_contains($text, 'invalid address') || str_contains($text, 'must provide at least one recipient') => ['address', 'The email address isn\'t valid.', true],
            default => ['unknown', 'The email could not be sent.', false],
        };
        return ['ok' => false, 'category' => $category, 'message' => $message, 'permanent' => $permanent, 'code' => $code];
    }
}
