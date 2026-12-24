<?php

declare(strict_types=1);

namespace App\Core;

use App\Middleware\AuthMiddleware;
use App\Middleware\CsrfMiddleware;
use App\Middleware\PermissionMiddleware;

/**
 * Tiny router: "/api/team/{id}" patterns, per-route middleware written as strings:
 *   'auth'              signed-in user (any role)
 *   'auth:super_admin'  signed in through the Super Admin login with the super_admin role
 *   'can:team.edit'     permission check (Super Admin passes every check)
 *   'csrf'              X-CSRF-Token must match the session (unsafe methods)
 */
final class Router
{
    /** @var list<array{method: string, regex: string, keys: list<string>, handler: array{class-string, string}, middleware: list<string>}> */
    private array $routes = [];

    /** @var array<string, class-string> */
    private const MIDDLEWARE = [
        'auth' => AuthMiddleware::class,
        'can' => PermissionMiddleware::class,
        'csrf' => CsrfMiddleware::class,
    ];

    /** @param array{class-string, string} $handler @param list<string> $middleware */
    public function add(string $method, string $pattern, array $handler, array $middleware = []): void
    {
        preg_match_all('/\{(\w+)\}/', $pattern, $m);
        $regex = '#^' . preg_replace('/\\\{(\w+)\\\}/', '([^/]+)', preg_quote($pattern, '#')) . '$#';
        $this->routes[] = [
            'method' => $method,
            'regex' => $regex,
            'keys' => $m[1],
            'handler' => $handler,
            'middleware' => $middleware,
        ];
    }

    public function get(string $p, array $h, array $mw = []): void { $this->add('GET', $p, $h, $mw); }
    public function post(string $p, array $h, array $mw = []): void { $this->add('POST', $p, $h, $mw); }
    public function put(string $p, array $h, array $mw = []): void { $this->add('PUT', $p, $h, $mw); }
    public function delete(string $p, array $h, array $mw = []): void { $this->add('DELETE', $p, $h, $mw); }

    public function dispatch(Request $request): void
    {
        $allowed = [];
        foreach ($this->routes as $route) {
            if (!preg_match($route['regex'], $request->path, $match)) {
                continue;
            }
            if ($route['method'] !== $request->method) {
                $allowed[] = $route['method'];
                continue;
            }
            $request->params = array_combine($route['keys'], array_slice($match, 1)) ?: [];

            foreach ($route['middleware'] as $spec) {
                [$name, $arg] = array_pad(explode(':', $spec, 2), 2, null);
                $class = self::MIDDLEWARE[$name] ?? throw new \LogicException("Unknown middleware {$name}");
                (new $class())->handle($request, $arg);
            }

            [$class, $method] = $route['handler'];
            (new $class())->{$method}($request);
            return;
        }

        if ($allowed) {
            throw new HttpException(405, 'Method not allowed.', null, 'method_not_allowed', [
                'Allow' => implode(', ', array_unique($allowed)),
            ]);
        }
        throw HttpException::notFound('That API endpoint does not exist.');
    }
}
