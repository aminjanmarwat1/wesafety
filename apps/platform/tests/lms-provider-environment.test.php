<?php
declare(strict_types=1);

// The automated tests' fake LMS must never be selectable outside testing/local development. Runs the
// real LmsProviders with a stub Config; no bootstrap, .env, database or network.
namespace App\Core {
    final class Config {
        public static ?string $env = null;
        public static function get(string $key, mixed $default = null): mixed { return $key === 'app.env' ? (self::$env ?? $default) : $default; }
    }
}
namespace {
    spl_autoload_register(static function (string $class): void {
        if (str_starts_with($class, 'App\\')) {
            $path = dirname(__DIR__) . '/api/app/' . str_replace('\\', '/', substr($class, 4)) . '.php';
            if (is_file($path)) require $path;
        }
    });
    use App\Core\Config;
    use App\Services\Lms\LmsProviders;

    $fails = 0;
    $expect = ['testing' => true, 'local' => true, 'staging' => false, 'production' => false, 'prod' => false, null => false];
    foreach ($expect as $env => $allowed) {
        Config::$env = $env === '' ? null : (string) $env;
        $offered = LmsProviders::exists('mock');
        $made = LmsProviders::make('mock', 'http://127.0.0.1:1', 'k') !== null;
        $label = $env === '' ? 'unset (production default)' : (string) $env;
        $ok = $offered === $allowed && $made === $allowed && !LmsProviders::hasAdapter('custom');
        echo ($ok ? 'PASS ' : 'FAIL ') . "mock LMS " . ($allowed ? 'available' : 'refused') . " for APP_ENV={$label}\n";
        $fails += $ok ? 0 : 1;
    }
    echo $fails === 0 ? count($expect) . " LMS provider environment checks passed.\n" : "{$fails} LMS provider environment checks FAILED.\n";
    exit($fails === 0 ? 0 : 1);
}
