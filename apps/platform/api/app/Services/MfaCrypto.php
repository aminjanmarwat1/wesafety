<?php
declare(strict_types=1);
namespace App\Services;
use App\Core\Config;

/** Standard OpenSSL AEAD with a distinct deployment key; never logs plaintext. */
final class MfaCrypto
{
    private const CONTEXT = 'tst-mfa-secret-v1';
    public static function ready(): bool
    {
        return PHP_VERSION_ID >= 80200 && extension_loaded('openssl') && self::key() !== null;
    }
    public static function encrypt(string $plain): string
    {
        $key = self::key() ?? throw new \RuntimeException('The MFA encryption key is unavailable.');
        $iv = random_bytes(12);
        $tag = '';
        $cipher = openssl_encrypt($plain,'aes-256-gcm',$key,OPENSSL_RAW_DATA,$iv,$tag,self::CONTEXT,16);
        if ($cipher === false) throw new \RuntimeException('The MFA secret could not be encrypted.');
        return 'v1:'.base64_encode($iv.$tag.$cipher);
    }
    public static function decrypt(?string $stored): ?string
    {
        $key = self::key();
        if ($key === null || $stored === null || !str_starts_with($stored,'v1:')) return null;
        $bytes = base64_decode(substr($stored,3),true);
        if ($bytes === false || strlen($bytes)<29) return null;
        $plain = openssl_decrypt(substr($bytes,28),'aes-256-gcm',$key,OPENSSL_RAW_DATA,substr($bytes,0,12),substr($bytes,12,16),self::CONTEXT);
        return $plain === false ? null : $plain;
    }
    private static function key(): ?string
    {
        $raw = base64_decode(trim((string) Config::get('app.mfa.encryption_key','')),true);
        return is_string($raw) && strlen($raw) === 32 ? $raw : null;
    }
}
