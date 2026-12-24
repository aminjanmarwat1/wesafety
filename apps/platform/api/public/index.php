<?php

declare(strict_types=1);

/*
 * Front controller. Apache: requests are rewritten here (.htaccess).
 * Development: php -S 127.0.0.1:8000 -t api/public api/public/index.php
 */

require dirname(__DIR__) . '/bootstrap.php';

use App\Core\HttpException;
use App\Core\Request;
use App\Core\Router;
use App\Middleware\CorsMiddleware;
use App\Responses\ApiResponse;
use App\Services\PlatformSettingsService;

try {
    $request = Request::capture();
    CorsMiddleware::handle($request);
    // The Super Admin's saved platform settings (password, sessions, sign-in, registration, identity).
    PlatformSettingsService::apply();

    $router = new Router();
    require API_ROOT . '/routes/api.php';
    $router->dispatch($request);

    ApiResponse::error('No response.', 500);
} catch (HttpException $e) {
    foreach ($e->headers as $name => $value) {
        header("{$name}: {$value}");
    }
    ApiResponse::error($e->getMessage(), $e->status, $e->errors, $e->errorCode);
} catch (Throwable $e) {
    // Full details go to the log only; the client gets a safe, generic message.
    $id = bin2hex(random_bytes(4));
    error_log(sprintf(
        "[%s] [%s] %s: %s in %s:%d\n%s",
        gmdate('c'),
        $id,
        $e::class,
        $e->getMessage(),
        $e->getFile(),
        $e->getLine(),
        $e->getTraceAsString(),
    ));
    $db = $e instanceof PDOException;
    ApiResponse::error(
        $db ? 'The service is temporarily unavailable. Please try again shortly.' : 'Something went wrong. Please try again.',
        $db ? 503 : 500,
        null,
        "server_error:{$id}",
    );
}
