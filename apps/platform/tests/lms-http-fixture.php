<?php
declare(strict_types=1);

// Calls the real App\Services\Lms\LmsHttp against a loopback fake server and prints the outcome as
// JSON: {ok, ambiguous, message}. No bootstrap, no .env, no database, no real LMS.
//   php lms-http-fixture.php <port> <GET|POST> <path> <secret>
namespace App\Core {
    final class Config {
        public static function get(string $key, mixed $default = null): mixed { return $key === 'app.lms.timeout_seconds' ? 1 : $default; }
    }
}
namespace {
    spl_autoload_register(static function (string $class): void {
        if (str_starts_with($class, 'App\\Services\\Lms\\')) {
            require dirname(__DIR__) . '/api/app/Services/Lms/' . substr($class, 17) . '.php';
        }
    });
    [, $port, $method, $path, $secret] = $argv;
    $http = new App\Services\Lms\LmsHttp("http://127.0.0.1:{$port}", ['Authorization' => "Bearer {$secret}"], $secret);
    try {
        $r = $method === 'GET' ? $http->get($path) : $http->post($path, ['userId' => 'U1', 'courseId' => 'C1', 'externalRef' => 'tst-enrollment-1']);
        echo json_encode(['ok' => true, 'ambiguous' => false, 'message' => '', 'body' => $r]);
    } catch (App\Services\Lms\LmsException $e) {
        echo json_encode(['ok' => false, 'ambiguous' => $e->ambiguous, 'message' => $e->getMessage()]);
    }
}
