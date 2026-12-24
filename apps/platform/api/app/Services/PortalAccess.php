<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;

/**
 * Data-driven portal routing (Phase 1.3.1).
 *
 * The portal a user may open comes from their role's `roles.portal` column, mapped to an
 * application by `config/app.php` → `portals.apps`. Nothing here grants a permission: it only
 * answers "which portal does this account belong to, where does it land, and which sign-in page
 * may open it". Permissions are still checked by the `can:` / `auth:super_admin` middleware.
 *
 * A roles.portal value that is not mapped (or maps to null) has no portal: such an account can't
 * sign in and its sessions are refused (deny by default).
 */
final class PortalAccess
{
    public const SUPER_ADMIN = 'super_admin';
    public const ADMIN = 'admin';
    public const SALES_AGENT = 'sales_agent';
    public const AFFILIATE = 'affiliate';
    public const STUDENT = 'student';

    /** Sign-in entries accepted by POST /api/auth/login {entry}. */
    public const ENTRIES = ['common', 'admin'];

    /**
     * The portal this user opens, or null when no granting role opens one. Stage 1.3.2: decided from the
     * user's effective roles (RoleResolver — primary + allowed, active additional roles), so a disabled
     * primary role no longer opens anything by itself. @param array<string, mixed> $user
     */
    public static function forUser(array $user): ?string
    {
        return RoleResolver::resolve($user)['portal'];
    }

    /** The portal one roles.portal value opens (config portals.apps), or null when it opens none. */
    public static function appFor(string $rolePortal): ?string
    {
        $apps = (array) Config::get('app.portals.apps', []);
        $portal = $apps[$rolePortal] ?? null;
        return in_array($portal, [self::SUPER_ADMIN, self::ADMIN, self::SALES_AGENT, self::AFFILIATE, self::STUDENT], true)
            ? $portal
            : null;
    }

    /** Default landing path of a portal (the Admin portal may override it with a start page). */
    public static function home(?string $portal): ?string
    {
        if ($portal === null) {
            return null;
        }
        $homes = (array) Config::get('app.portals.homes', []);
        return isset($homes[$portal]) ? (string) $homes[$portal] : null;
    }

    /** Whether a sign-in entry ('common' = /login, 'admin' = /admin) may open this portal. */
    public static function entryAllows(string $entry, string $portal): bool
    {
        $entries = (array) Config::get('app.portals.entries', []);
        return in_array($portal, (array) ($entries[$entry] ?? []), true);
    }

    /**
     * The session type a portal gets: the Super Admin portal is the elevated `super_admin` session
     * (required by `auth:super_admin`); every other portal shares the `common` session.
     */
    public static function sessionType(string $portal): string
    {
        return $portal === self::SUPER_ADMIN ? 'super_admin' : 'common';
    }
}
