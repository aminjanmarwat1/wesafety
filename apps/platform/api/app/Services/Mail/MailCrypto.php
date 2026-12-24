<?php

declare(strict_types=1);

namespace App\Services\Mail;

use App\Core\Config;

/**
 * Encrypts mail secrets at rest (the SMTP password; a queued password-reset link until it is sent):
 * AES-256-GCM with the server-side key MAIL_ENCRYPTION_KEY (base64, 32 bytes) — a different key
 * from the LMS one, so one leaked key never opens the other. Stored as "v1:" + base64(iv | tag |
 * ciphertext). Same scheme as App\Services\Lms\LmsCrypto.
 */
final class MailCrypto
{
    public static function ready(): bool
    {
        return self::key() !== null;
    }

    public static function encrypt(string $plain): string
    {
        $key = self::key() ?? throw new \RuntimeException('MAIL_ENCRYPTION_KEY is not set on the server.');
        $iv = random_bytes(12);
        $tag = '';
        $cipher = openssl_encrypt($plain, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
        if ($cipher === false) {
            throw new \RuntimeException('The value could not be encrypted.');
        }
        return 'v1:' . base64_encode($iv . $tag . $cipher);
    }

    /** null when it can't be decrypted (wrong or missing server key, or tampered data). */
    public static function decrypt(?string $stored): ?string
    {
        $key = self::key();
        if ($key === null || $stored === null || !str_starts_with($stored, 'v1:')) {
            return null;
        }
        $raw = base64_decode(substr($stored, 3), true);
        if ($raw === false || strlen($raw) < 29) {
            return null;
        }
        $plain = openssl_decrypt(substr($raw, 28), 'aes-256-gcm', $key, OPENSSL_RAW_DATA, substr($raw, 0, 12), substr($raw, 12, 16));
        return $plain === false ? null : $plain;
    }

    private static function key(): ?string
    {
        $b64 = trim((string) Config::get('app.mail.encryption_key', ''));
        $key = $b64 !== '' ? base64_decode($b64, true) : false;
        return is_string($key) && strlen($key) === 32 ? $key : null;
    }
}
