<?php
declare(strict_types=1);
namespace App\Core {
    final class Config {
        public static function get(string $key, mixed $default = null): mixed {
            return match ($key) { 'app.mail.timeout_seconds' => 1, 'app.mail.frontend_url' => 'https://portal.invalid', default => $default };
        }
    }
}
namespace {
    spl_autoload_register(static function (string $class): void {
        $root = dirname(__DIR__);
        $path = str_starts_with($class, 'PHPMailer\\PHPMailer\\')
            ? $root . '/api/lib/PHPMailer/src/' . substr($class, 20) . '.php'
            : $root . '/api/app/' . str_replace('\\', '/', substr($class, 4)) . '.php';
        if (is_file($path)) require $path;
    });
    $s = ['host' => '127.0.0.1', 'port' => (int) $argv[1], 'encryption' => 'none', 'auth' => $argv[2] === 'auth',
        'username' => 'isolated-fixture-user', 'password' => 'isolated-fixture-secret', 'from_email' => 'sender@example.invalid'];
    $result = (new App\Services\Mail\SmtpTransport($s))->send(['id' => 'fixture-id', 'to' => 'recipient@example.invalid', 'subject' => 'Fixture', 'html' => '<p>Fixture</p>', 'text' => 'Fixture']);
    echo json_encode($result, JSON_THROW_ON_ERROR);
}
