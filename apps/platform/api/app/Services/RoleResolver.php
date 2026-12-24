<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Models\Permission;
use PDOException;

/**
 * Role resolution for multiple roles per user (Stage 1.3.2,
 * docs/architecture/PHASE_1_3_2_IMPLEMENTATION_REPORT.md).
 *
 * A user's roles are their PRIMARY role (users.role_id, unchanged) plus ADDITIONAL roles granted in
 * user_roles. Only the server decides which of them grant anything — never the browser:
 *
 *   - Super Admin is exclusive: a Super Admin's additional grants are ignored, and the Super Admin role
 *     (or any protected role) granted as an additional role is ignored. Combining ordinary roles can
 *     never produce Super Admin: the Super Admin bypass checks the primary role only.
 *   - Disabled roles (roles.status = 'inactive') grant nothing — primary or additional.
 *   - An additional role grants only if it is assignable and opens the SAME portal as the primary role.
 *     Cross-portal combinations (e.g. a Sales Agent with a staff role) are not supported in this stage:
 *     the payee roles and payout/commission approval would meet in one account (segregation of duties).
 *   - Permissions are the union of the granting roles' permissions (additive; the model has no negative
 *     permissions). Team and role management (RoleService::RESERVED_MODULES) are never effective for a
 *     non-Super-Admin, whichever roles are combined.
 *   - Stage 1.3.4: a permission only takes effect in the portal(s) its API checks it (PermissionCatalogue
 *     scope): a stored grant outside the user's portal, or of a name the catalogue doesn't know, grants
 *     nothing. The Super Admin holds every permission that exists, whatever role_permissions says.
 */
final class RoleResolver
{
    /** Permission actions whose grant needs an explicit confirmation (a confirmation rule, not a restriction). */
    public const SENSITIVE_ACTIONS = PermissionCatalogue::SENSITIVE_ACTIONS;

    /** @var array<int, array<string, mixed>> resolution per user id, for one request */
    private static array $cache = [];

    /**
     * @param array<string, mixed> $user a users row with role columns (User::SELECT): id, role_id, role_slug, role_portal
     * @return array{
     *   superAdmin: bool,
     *   roles: list<array{id: int, slug: string, name: string, portal: ?string, primary: bool, active: bool, granting: bool, reason: ?string, assignedAt: ?string, assignedBy: ?int}>,
     *   effective: list<string>,
     *   portal: ?string,
     *   portals: list<string>,
     *   permissions: list<string>
     * }
     */
    public static function resolve(array $user): array
    {
        $uid = (int) $user['id'];
        if (isset(self::$cache[$uid]) && self::$cache[$uid]['primaryId'] === (int) $user['role_id']) {
            return self::$cache[$uid]['result'];
        }
        $primaryId = (int) $user['role_id'];
        $rows = self::rows($uid, $primaryId);
        $primary = null;
        foreach ($rows as $r) {
            if ((int) $r['id'] === $primaryId) {
                $primary = $r;
            }
        }
        $primaryApp = $primary ? PortalAccess::appFor((string) $primary['portal']) : null;
        $superAdmin = $primary !== null && $primary['slug'] === 'super_admin' && $primary['status'] === 'active';

        $roles = [];
        foreach ($rows as $r) {
            $isPrimary = (int) $r['id'] === $primaryId;
            $app = PortalAccess::appFor((string) $r['portal']);
            $reason = match (true) {
                $r['status'] !== 'active' => 'inactive',
                $app === null => 'no_portal',
                $isPrimary => null,
                $superAdmin => 'super_admin_exclusive',
                $r['slug'] === 'super_admin' || $app === PortalAccess::SUPER_ADMIN || (bool) $r['is_protected'] => 'protected',
                !(bool) $r['is_assignable'] => 'not_assignable',
                $app !== $primaryApp => 'other_portal',
                default => null,
            };
            $roles[] = [
                'id' => (int) $r['id'],
                'slug' => (string) $r['slug'],
                'name' => (string) $r['name'],
                'portal' => $app,
                'primary' => $isPrimary,
                'active' => $r['status'] === 'active',
                'granting' => $reason === null,
                'reason' => $reason,
                'assignedAt' => $isPrimary ? null : AuthService::iso($r['assigned_at'] ?? null),
                'assignedBy' => $isPrimary || $r['assigned_by'] === null ? null : (int) $r['assigned_by'],
            ];
        }

        $granting = array_values(array_filter($roles, static fn (array $r) => $r['granting']));
        // Every granting role opens the primary role's portal (cross-portal grants never grant).
        $portal = $granting ? $granting[0]['portal'] : null;
        if ($superAdmin) {
            $permissions = Permission::allNames();
        } else {
            $ids = array_map(static fn (array $r) => $r['id'], $granting);
            $permissions = $ids ? self::permissionsFor($ids) : [];
            $reserved = RoleService::RESERVED_MODULES;
            $permissions = array_values(array_filter(
                $permissions,
                static fn (string $p) => !in_array(explode('.', $p, 2)[0], $reserved, true) && PermissionCatalogue::appliesTo($p, $portal),
            ));
        }

        $result = [
            'superAdmin' => $superAdmin,
            'roles' => $roles,
            'effective' => array_map(static fn (array $r) => $r['slug'], $granting),
            'portal' => $portal,
            'portals' => $portal === null ? [] : [$portal],
            'permissions' => $permissions,
        ];
        self::$cache[$uid] = ['primaryId' => $primaryId, 'result' => $result];
        return $result;
    }

    /** Forget the cached resolution after a role change, so the next resolve() reads the database. */
    public static function forget(int $userId): void
    {
        unset(self::$cache[$userId]);
        ApplicationAccess::forget($userId); // application access is derived from the roles (Stage 1.3.3)
    }

    /** The sensitive permissions in a list (SENSITIVE_ACTIONS). @param list<string> $permissions @return list<string> */
    public static function sensitive(array $permissions): array
    {
        return array_values(array_filter($permissions, static function (string $p): bool {
            $action = explode('.', $p, 2)[1] ?? '';
            return in_array($action, self::SENSITIVE_ACTIONS, true);
        }));
    }

    /** Union of permission names for these roles, in permission-id order (same order as one role alone). @param list<int> $roleIds @return list<string> */
    public static function permissionsFor(array $roleIds): array
    {
        $marks = implode(',', array_fill(0, count($roleIds), '?'));
        return array_column(DB::all(
            "SELECT p.name FROM permissions p
              WHERE p.id IN (SELECT rp.permission_id FROM role_permissions rp WHERE rp.role_id IN ({$marks}))
              ORDER BY p.id",
            array_values($roleIds),
        ), 'name');
    }

    /** The primary role plus every granted role, with the grant's details. @return list<array<string, mixed>> */
    private static function rows(int $userId, int $primaryId): array
    {
        try {
            return DB::all(
                'SELECT r.id, r.slug, r.name, r.portal, r.status, r.is_assignable, r.is_protected, ur.assigned_at, ur.assigned_by
                   FROM roles r
                   LEFT JOIN user_roles ur ON ur.role_id = r.id AND ur.user_id = ?
                  WHERE r.id = ? OR ur.id IS NOT NULL
                  ORDER BY (r.id = ?) DESC, r.id',
                [$userId, $primaryId, $primaryId],
            );
        } catch (PDOException $e) {
            // Code deployed before migration 028: no additional roles exist yet, the primary role still works.
            if ($e->getCode() !== '42S02') {
                throw $e;
            }
            return DB::all(
                'SELECT r.id, r.slug, r.name, r.portal, r.status, r.is_assignable, r.is_protected, NULL AS assigned_at, NULL AS assigned_by
                   FROM roles r WHERE r.id = ?',
                [$primaryId],
            );
        }
    }
}
