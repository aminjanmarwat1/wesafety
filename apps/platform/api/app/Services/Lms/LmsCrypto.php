<?php

declare(strict_types=1);

namespace App\Services\Lms;

use App\Core\Config;

/**
 * Encrypts the LMS API key at rest: AES-256-GCM with the server-side key LMS_ENCRYPTION_KEY
 * (base64, 32 bytes). Stored as "v1:" + base64(iv | tag | ciphertext). The plain key exists only
 * in memory while a request talks to the LMS.
 */
final class LmsCrypto
{
    public static function ready(): bool
    {
        return self::key() !== null;
    }

    public static function encrypt(string $plain): string
    {
        $key = self::key() ?? throw new \RuntimeException('LMS_ENCRYPTION_KEY is not set on the server.');
        $iv = random_bytes(12);
        $tag = '';
        $cipher = openssl_encrypt($plain, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
        if ($cipher === false) {
            throw new \RuntimeException('The API key could not be encrypted.');
        }
        return 'v1:' . base64_encode($iv . $tag . $cipher);
    }

    /** null when it can't be decrypted (wrong or missing server key). */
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

    /**
     * Stage L7 (decision D10): a keyed lookup hash (HMAC-SHA256, 64 hex characters) for a value that is stored
     * encrypted but must stay unique and searchable, such as a Moodle user ID. The HMAC key is derived from
     * LMS_ENCRYPTION_KEY, so the hash can't be computed without the server key. null when the key is missing.
     */
    public static function lookupHash(string $purpose, string $value): ?string
    {
        $key = self::key();
        if ($key === null) {
            return null;
        }
        return hash_hmac('sha256', $purpose . "\0" . $value, hash_hmac('sha256', 'tst-lms-lookup-v1', $key, true));
    }

    private static function key(): ?string
    {
        $b64 = trim((string) Config::get('app.lms.encryption_key', ''));
        $key = $b64 !== '' ? base64_decode($b64, true) : false;
        return is_string($key) && strlen($key) === 32 ? $key : null;
    }
}
