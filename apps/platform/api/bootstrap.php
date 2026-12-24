<?php

declare(strict_types=1);

/*
 * Shared bootstrap for the HTTP front controller and the CLI scripts:
 * autoloading, .env, UTC, and error reporting that never reaches the client.
 */

define('API_ROOT', __DIR__);

if (PHP_VERSION_ID < 80100) {
    http_response_code(500);
    exit("PHP 8.1 or newer is required.\n");
}

// PSR-4 style autoloader: App\Foo\Bar → app/Foo/Bar.php
spl_autoload_register(static function (string $class): void {
    if (str_starts_with($class, 'RobThree\\Auth\\')) {
        $file = API_ROOT . '/lib/TwoFactorAuth/lib/' . str_replace('\\', '/', substr($class, strlen('RobThree\\Auth\\'))) . '.php';
        if (is_file($file)) require $file;
        return;
    }
    // Vendored PHPMailer (api/lib/PHPMailer — see its README for version and provenance).
    if (str_starts_with($class, 'PHPMailer\\PHPMailer\\')) {
        $file = API_ROOT . '/lib/PHPMailer/src/' . substr($class, strlen('PHPMailer\\PHPMailer\\')) . '.php';
        if (is_file($file)) {
            require $file;
        }
        return;
    }
    if (!str_starts_with($class, 'App\\')) {
        return;
    }
    $file = API_ROOT . '/app/' . str_replace('\\', '/', substr($class, 4)) . '.php';
    if (is_file($file)) {
        require $file;
    }
});

App\Core\Env::load(API_ROOT . '/.env');

date_default_timezone_set('UTC');
mb_internal_encoding('UTF-8');

error_reporting(E_ALL);
ini_set('display_errors', '0');
ini_set('log_errors', '1');
ini_set('error_log', API_ROOT . '/storage/logs/php-error.log');
// Logged stack traces never include argument values (a secret passed to a function would
// otherwise be written to the log). Some php.ini files, including XAMPP's, leave this off.
ini_set('zend.exception_ignore_args', '1');

// Warnings and notices become exceptions so they're handled (and logged) in one place.
set_error_handler(static function (int $severity, string $message, string $file, int $line): bool {
    if (!(error_reporting() & $severity)) {
        return false;
    }
    throw new ErrorException($message, 0, $severity, $file, $line);
});
