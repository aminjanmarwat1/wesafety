<?php

declare(strict_types=1);

namespace App\Middleware;

use App\Core\HttpException;
use App\Core\Request;

/** `can:team.edit` — runs after `auth`. The Super Admin holds every permission. */
final class PermissionMiddleware
{
    public function handle(Request $request, ?string $permission): void
    {
        if ($request->user === null) {
            throw HttpException::unauthorized();
        }
        if (!$permission || !self::allows($request, $permission)) {
            throw HttpException::forbidden();
        }
    }

    /** For checks inside services (e.g. a bulk action whose permission depends on the action). */
    public static function allows(Request $request, string $permission): bool
    {
        if ($request->user === null) {
            return false;
        }
        return $request->user['role_slug'] === 'super_admin'
            || in_array($permission, $request->user['permissions'] ?? [], true);
    }

    public static function authorize(Request $request, string $permission): void
    {
        if (!self::allows($request, $permission)) {
            throw HttpException::forbidden();
        }
    }
}
