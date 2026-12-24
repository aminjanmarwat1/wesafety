<?php

declare(strict_types=1);

namespace App\Middleware;

use App\Core\HttpException;
use App\Core\Request;

/**
 * Double-submit check for state-changing requests: the X-CSRF-Token header must match the
 * token issued with this session (only its hash is stored). Runs after `auth`.
 */
final class CsrfMiddleware
{
    public function handle(Request $request, ?string $arg): void
    {
        if (!$request->isUnsafe()) {
            return;
        }
        $header = (string) $request->header('X-CSRF-Token');
        $expected = (string) ($request->session['csrf_hash'] ?? '');
        if ($header === '' || $expected === '' || !hash_equals($expected, hash('sha256', $header))) {
            throw new HttpException(419, 'Your session token is out of date. Refresh the page and try again.', null, 'csrf_mismatch');
        }
    }
}
