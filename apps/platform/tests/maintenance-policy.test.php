<?php
declare(strict_types=1);
namespace App\Core {
    final class Config {
        public static bool $enabled = false;
        public static function get(string $key, mixed $default = null): mixed {
            return $key === 'app.maintenance.enabled' ? self::$enabled : $default;
        }
    }
}
namespace {
    spl_autoload_register(static function (string $class): void {
        if (str_starts_with($class, 'App\\')) {
            require dirname(__DIR__) . '/api/app/' . str_replace('\\', '/', substr($class, 4)) . '.php';
        }
    });
    $passed = 0;
    foreach ([false, true] as $enabled) {
        App\Core\Config::$enabled = $enabled;
        foreach (['super_admin','admin','student','affiliate','sales_agent','finance','support'] as $role) {
            foreach (['/api/announcements','/api/auth/me','/api/auth/logout','/api/auth/change-password'] as $path) {
                $_SERVER['REQUEST_URI'] = $path;
                $request = App\Core\Request::capture();
                $request->user = ['id' => 1, 'role_slug' => $role];
                $request->session = ['portal' => $role === 'super_admin' ? 'super_admin' : 'common'];
                $blocked = $enabled && $role !== 'super_admin' && $path === '/api/announcements';
                try {
                    App\Services\MaintenanceMode::enforce($request);
                    if ($blocked) throw new RuntimeException('Business access was allowed during maintenance');
                } catch (App\Core\HttpException $error) {
                    if (!$blocked || $error->status !== 503 || $error->errorCode !== 'maintenance_mode' || ($error->headers['Retry-After'] ?? '') !== '300') {
                        throw new RuntimeException('Incorrect maintenance policy response');
                    }
                }
                $passed++;
            }
        }
    }
    $_SERVER['REQUEST_URI'] = '/api/settings/platform';
    App\Core\Config::$enabled = true;
    $request = App\Core\Request::capture();
    $request->user = ['role_slug' => 'super_admin'];
    $request->session = ['portal' => 'common'];
    try {
        App\Services\MaintenanceMode::enforce($request);
        throw new RuntimeException('Common session bypassed maintenance');
    } catch (App\Core\HttpException $error) {
        if ($error->errorCode !== 'maintenance_mode') throw $error;
    }
    $passed++;
    echo "{$passed} maintenance policy checks passed.\n";
}
