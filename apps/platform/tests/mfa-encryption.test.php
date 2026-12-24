<?php
declare(strict_types=1);
namespace App\Core {
    final class Config {
        public static string $key = '';
        public static function get(string $name, mixed $default = null): mixed {
            if ($name !== 'app.mfa.encryption_key') throw new \RuntimeException('Unexpected secret configuration family.');
            return self::$key;
        }
    }
}
namespace {
    require dirname(__DIR__).'/api/app/Services/MfaCrypto.php';
    $passed = 0;
    $check = static function (bool $value) use (&$passed): void { if (!$value) throw new \RuntimeException('MFA encryption review failed.'); $passed++; };
    foreach (['',base64_encode('short'),base64_encode(str_repeat('x',33)),'not-base64!'] as $key) {
        App\Core\Config::$key = $key;
        $check(!App\Services\MfaCrypto::ready());
    }
    App\Core\Config::$key = base64_encode(str_repeat('a',32));
    $check(App\Services\MfaCrypto::ready());
    $secret = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    $stored = App\Services\MfaCrypto::encrypt($secret);
    $check(App\Services\MfaCrypto::decrypt($stored) === $secret);
    $check(!str_contains($stored,$secret));
    $check(App\Services\MfaCrypto::encrypt($secret) !== $stored);
    $bytes = base64_decode(substr($stored,3),true);
    $bytes[strlen($bytes)-1] = chr(ord($bytes[strlen($bytes)-1]) ^ 1);
    $check(App\Services\MfaCrypto::decrypt('v1:'.base64_encode($bytes)) === null);
    App\Core\Config::$key = base64_encode(str_repeat('b',32));
    $check(App\Services\MfaCrypto::decrypt($stored) === null);
    App\Core\Config::$key = base64_encode(str_repeat('a',32));
    $iv = random_bytes(12); $tag = '';
    $cipher = openssl_encrypt($secret,'aes-256-gcm',str_repeat('a',32),OPENSSL_RAW_DATA,$iv,$tag,'unrelated-secret-domain',16);
    $check(App\Services\MfaCrypto::decrypt('v1:'.base64_encode($iv.$tag.$cipher)) === null);
    $check(App\Services\MfaCrypto::decrypt('v1:not-base64') === null);
    echo "$passed MFA encryption regression checks passed\n";
}
