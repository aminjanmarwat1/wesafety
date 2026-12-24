<?php

declare(strict_types=1);

// Isolated regression harness: fake Database/Env, no bootstrap, no PDO and no network.
namespace App\Core {
    final class Config {
        public static array $values = ['app.env' => 'production'];
        public static function get(string $key, mixed $default = null): mixed { return self::$values[$key] ?? $default; }
    }
    final class Env {
        public static array $values = [];
        public static function get(string $key, ?string $default = null): ?string { return self::$values[$key] ?? $default; }
    }
    final class Database {
        public static array $writes = [];
        public static bool $ownerExists = false;
        public static function transaction(callable $fn): mixed { return $fn(); }
        public static function query(string $sql, array $params = []): void {
            if (!preg_match('/^(?:INSERT(?: IGNORE)? INTO|UPDATE) (roles|permissions|role_permissions|departments|users)\b/', trim($sql), $m)) {
                throw new \RuntimeException('Unexpected operational query in production seeder');
            }
            self::$writes[] = $m[1];
            if ($m[1] === 'users' && str_starts_with(trim($sql), 'INSERT')) {
                if ($params[7] !== 'super_admin' || $params[13] !== 1) {
                    throw new \RuntimeException('Production user must be a protected Super Admin');
                }
            }
        }
        public static function value(string $sql, array $params = []): mixed {
            if (str_contains($sql, 'FROM users')) return self::$ownerExists ? 1 : null;
            return str_contains($sql, 'COUNT(*)') ? 0 : 1;
        }
        public static function lastId(): int { return 1; }
        public static function now(): string { return '2026-10-09 00:00:00'; }
    }
}
namespace App\Helpers {
    final class Str { public static function uuid(): string { return '00000000-0000-0000-0000-000000000001'; } }
}
namespace App\Services {
    final class NotificationService { public static function muted(callable $fn): mixed { return $fn(); } }
}
namespace {
    require dirname(__DIR__) . '/api/database/seeds/DatabaseSeeder.php';
    require dirname(__DIR__) . '/api/app/Services/Mail/MailCrypto.php';
    use App\Core\Config;
    use App\Core\Database;
    use App\Core\Env;
    use App\Services\Mail\MailCrypto;

    function check(bool $ok, string $message): void {
        if (!$ok) throw new RuntimeException($message);
    }
    $valid = ['SEED_SUPER_ADMIN_EMAIL' => 'owner@production.invalid', 'SEED_SUPER_ADMIN_PASSWORD' => 'TestOnly-Unique-Password'];
    // Demo data and the default credential are for local development and automated tests only:
    // staging and an unset/unknown APP_ENV must initialize exactly like production.
    foreach (['production', 'staging', 'prod', 'development', '', 'LOCAL', null] as $env) {
        $label = $env ?? 'unset';
        Config::$values['app.env'] = $env;
        check(!DatabaseSeeder::demoAllowed(), "Demo seeding must be refused for APP_ENV={$label}");
        foreach ([[], ['SEED_SUPER_ADMIN_EMAIL' => 'invalid'], $valid + []] as $index => $settings) {
            if ($index === 2) $settings['SEED_SUPER_ADMIN_PASSWORD'] = 'short';
            Env::$values = $settings;
            Database::$writes = [];
            try {
                (new DatabaseSeeder())->run();
                throw new RuntimeException("Missing credentials unexpectedly accepted for APP_ENV={$label}");
            } catch (RuntimeException $e) {
                check(str_starts_with($e->getMessage(), 'Set '), 'Expected credential preflight failure');
                check(Database::$writes === [], 'Invalid initialization must fail before any writes');
            }
        }
        Env::$values = $valid;
        foreach ([false, true] as $exists) {
            Database::$ownerExists = $exists;
            Database::$writes = [];
            ob_start();
            (new DatabaseSeeder())->run();
            ob_end_clean();
            check(count(array_filter(Database::$writes, static fn ($t) => $t === 'users')) === 1, 'Exactly one owner insert/protection update expected');
            check(count(array_diff(Database::$writes, ['roles', 'permissions', 'role_permissions', 'departments', 'users'])) === 0, "Only minimal system tables may be written for APP_ENV={$label}");
        }
    }
    foreach (['local', 'testing'] as $env) {
        Config::$values['app.env'] = $env;
        check(DatabaseSeeder::demoAllowed(), "Demo seeding must stay available for APP_ENV={$env}");
    }
    Config::$values['app.env'] = 'production';
    Database::$ownerExists = false;
    echo "PASS: production credential preflight fails before writes (production, staging, unknown, unset)\n";
    echo "PASS: production seeder creates/reuses only owner and reference data; no demo data or financial backfills outside local/testing\n";

    check(!MailCrypto::ready(), 'Unset encryption key must be unavailable');
    Config::$values['app.mail.encryption_key'] = base64_encode(random_bytes(32));
    check(MailCrypto::ready(), 'Valid ephemeral key must be available');
    $cipher = MailCrypto::encrypt('test-only secret');
    check(!str_contains($cipher, 'test-only secret'), 'Ciphertext must not contain plaintext');
    check(MailCrypto::decrypt($cipher) === 'test-only secret', 'AES-GCM must roundtrip');
    $raw = base64_decode(substr($cipher, 3), true);
    $raw[28] = chr(ord($raw[28]) ^ 1);
    check(MailCrypto::decrypt('v1:' . base64_encode($raw)) === null, 'Tampered ciphertext must be rejected');
    Config::$values['app.mail.encryption_key'] = base64_encode(random_bytes(32));
    check(MailCrypto::decrypt($cipher) === null, 'Different key must not decrypt');
    echo "PASS: mail encryption roundtrip, tamper detection and key isolation (no SMTP)\n";
}
