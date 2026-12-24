<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Models\Permission;
use App\Models\Role;
use PDOException;

/**
 * Roles and their permissions — Super Admin only (routes use `auth:super_admin` and roles.view / roles.edit).
 *
 * Stage 1.3.4 rules (docs/architecture/PHASE_1_3_4_IMPLEMENTATION_REPORT.md):
 *   - The Super Admin role is protected: it always holds every permission and can't be changed.
 *   - Nobody changes the permissions of a role they hold (primary or additional).
 *   - Team and role management (RESERVED_MODULES) are never granted to another role.
 *   - A permission can only be ADDED to a role whose portal it takes effect in (PermissionCatalogue scope);
 *     grants stored before keep working only where they apply and can always be removed.
 *   - Adding sensitive permissions (delete, approve, process, adjust, refund, …) needs {confirm: true}.
 *   - A full save based on an older permission list is refused (version), so two editors can't overwrite
 *     each other unnoticed.
 *   - Every change is written to user_activity_logs (target: the role) with what was added and removed.
 */
final class RoleService
{
    /** Modules that stay with the Super Admin: never granted to another role, never effective through combined roles (RoleResolver). */
    public const RESERVED_MODULES = PermissionCatalogue::RESERVED_MODULES;

    /** GET /api/roles @return list<array<string, mixed>> */
    public static function list(?Request $request = null): array
    {
        $held = $request ? self::heldBy($request) : [];
        return array_map(static fn (array $r) => self::present($r, $held), Role::all());
    }

    public static function find(string $id): array
    {
        $role = Role::find($id);
        if (!$role) {
            throw HttpException::notFound('Role not found.');
        }
        return $role;
    }

    /** @return array<string, mixed> */
    public static function show(string $id, ?Request $request = null): array
    {
        return self::present(self::find($id), $request ? self::heldBy($request) : []);
    }

    /** GET /api/permissions/catalogue — modules, labels, scope and flags; names stored but unknown to the catalogue. */
    public static function catalogue(): array
    {
        return PermissionCatalogue::present(Permission::descriptions()) + [
            'unrecognised' => array_values(array_diff(Permission::allNames(), array_keys(PermissionCatalogue::all()))),
        ];
    }

    /** PUT /api/roles/{id}/permissions {permissions: [...], version?, confirm?} — replaces the role's list. */
    public static function updatePermissions(Request $request, string $id): array
    {
        $role = self::find($id);
        self::guard($request, $role);

        $names = $request->input('permissions');
        if (!is_array($names) || array_filter($names, static fn ($n) => !is_string($n))) {
            throw HttpException::validation(['permissions' => 'Send the permissions as a list of names, e.g. "orders.view".']);
        }
        $names = array_values(array_unique($names));
        // Create / Edit / Delete (and a module's other permissions) need its View where both work in one portal.
        foreach ($names as $name) {
            $requires = PermissionCatalogue::get($name)['requires'] ?? null;
            if ($requires !== null && !in_array($requires, $names, true)) {
                $names[] = $requires;
            }
        }
        self::assertNotReserved($names);
        $ids = Permission::idsByName($names);
        $unknown = array_values(array_diff($names, array_keys($ids)));
        if ($unknown) {
            throw new HttpException(422, 'Unknown permission: ' . implode(', ', array_slice($unknown, 0, 5)) . '.', ['permissions' => 'Unknown permission.'], 'unknown_permission');
        }

        $before = Permission::namesForRole((int) $role['id']);
        $version = $request->input('version');
        if (is_string($version) && $version !== '' && !hash_equals(self::version($before), $version)) {
            throw new HttpException(409, "{$role['name']}'s permissions were changed since you opened them. Reload to see the current list, then try again.", null, 'permissions_changed');
        }
        $added = array_values(array_diff($names, $before));
        $removed = array_values(array_diff($before, $names));
        self::assertApplicable($role, $added);
        self::assertConfirmed($request, $role, $added);

        if ($added || $removed) {
            DB::transaction(static function () use ($request, $role, $ids, $added, $removed, $before, $names): void {
                Permission::replaceForRole((int) $role['id'], array_values(array_map('intval', $ids)));
                ActivityLogger::log(
                    $request,
                    'roles.permissions_updated',
                    sprintf('Updated %s permissions (+%d, −%d)', $role['name'], count($added), count($removed)),
                    (int) $role['id'],
                    ['added' => $added, 'removed' => $removed, 'sensitiveAdded' => RoleResolver::sensitive($added),
                        'before' => count($before), 'after' => count($names), 'version' => [self::version($before), self::version($names)]],
                    null,
                    'role',
                );
            });
        }
        return self::show((string) $role['id'], $request);
    }

    /** POST /api/roles/{id}/permissions/{permission} {confirm?} — grants one permission (and the View it needs). */
    public static function grant(Request $request, string $id, string $name): array
    {
        $role = self::find($id);
        self::guard($request, $role);
        $permission = self::known($name);
        self::assertNotReserved([$name]);
        self::assertApplicable($role, [$name]);
        $before = Permission::namesForRole((int) $role['id']);
        if (in_array($name, $before, true)) {
            throw new HttpException(409, "{$role['name']} already has {$name}.", null, 'already_granted');
        }
        $added = [$name];
        if ($permission['requires'] !== null && !in_array($permission['requires'], $before, true)) {
            $added[] = $permission['requires'];
        }
        self::assertConfirmed($request, $role, $added);

        DB::transaction(static function () use ($request, $role, $name, $added): void {
            foreach (Permission::idsByName($added) as $pid) {
                DB::query('INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)', [(int) $role['id'], (int) $pid]);
            }
            ActivityLogger::log($request, 'roles.permission_granted', "Granted {$name} to {$role['name']}", (int) $role['id'], [
                'permission' => $name, 'added' => $added, 'removed' => [], 'sensitiveAdded' => RoleResolver::sensitive($added),
            ], null, 'role');
        });
        return self::show((string) $role['id'], $request);
    }

    /** DELETE /api/roles/{id}/permissions/{permission} — revokes one permission. */
    public static function revoke(Request $request, string $id, string $name): array
    {
        $role = self::find($id);
        self::guard($request, $role);
        if (!Permission::idsByName([$name])) {
            throw new HttpException(404, "There's no permission called {$name}.", null, 'unknown_permission');
        }
        $before = Permission::namesForRole((int) $role['id']);
        if (!in_array($name, $before, true)) {
            throw new HttpException(409, "{$role['name']} doesn't have {$name}.", null, 'not_granted');
        }
        $dependents = array_values(array_filter($before, static fn (string $n) => (PermissionCatalogue::get($n)['requires'] ?? null) === $name));
        if ($dependents) {
            throw new HttpException(409, 'Remove ' . implode(', ', $dependents) . " first: they need {$name}.", ['permissions' => $dependents], 'permission_required');
        }

        DB::transaction(static function () use ($request, $role, $name): void {
            DB::query(
                'DELETE rp FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ? AND p.name = ?',
                [(int) $role['id'], $name],
            );
            ActivityLogger::log($request, 'roles.permission_revoked', "Revoked {$name} from {$role['name']}", (int) $role['id'], [
                'permission' => $name, 'added' => [], 'removed' => [$name],
            ], null, 'role');
        });
        return self::show((string) $role['id'], $request);
    }

    /** GET /api/roles/{id}/history — the latest permission changes of a role (from the audit log). */
    public static function history(string $id): array
    {
        $role = self::find($id);
        $rows = DB::all(
            "SELECT l.id, l.action, l.description, l.metadata, l.created_at, u.full_name AS actor
               FROM user_activity_logs l LEFT JOIN users u ON u.id = l.user_id
              WHERE l.target_type = 'role' AND l.target_id = ? AND l.action LIKE 'roles.%'
              ORDER BY l.id DESC LIMIT 25",
            [(int) $role['id']],
        );
        return array_map(static function (array $r): array {
            $meta = is_string($r['metadata']) ? (json_decode($r['metadata'], true) ?: []) : [];
            return [
                'id' => (int) $r['id'],
                'action' => $r['action'],
                'description' => $r['description'],
                'actor' => $r['actor'],
                'at' => AuthService::iso($r['created_at']),
                'added' => array_values(array_filter((array) ($meta['added'] ?? []), 'is_string')),
                'removed' => array_values(array_filter((array) ($meta['removed'] ?? []), 'is_string')),
            ];
        }, $rows);
    }

    /** Fingerprint of a permission list (order-independent), for the full save's conflict check. */
    public static function version(array $names): string
    {
        sort($names);
        return substr(hash('sha256', implode(',', $names)), 0, 16);
    }

    /** @param list<int> $held role ids the viewer holds */
    private static function present(array $role, array $held): array
    {
        $names = Permission::namesForRole((int) $role['id']);
        $protected = self::isProtected($role);
        $portal = PermissionCatalogue::portalOfRole((string) $role['portal']);
        $applicable = $protected ? [] : PermissionCatalogue::applicableTo($portal);
        $reason = match (true) {
            $protected => "{$role['name']} always has every permission. It's a protected system role and can't be changed.",
            in_array((int) $role['id'], $held, true) => "You hold the {$role['name']} role, so you can't change its permissions.",
            !$applicable => 'No permissions apply to the ' . (PermissionCatalogue::PORTALS[$portal] ?? 'its portal')
                . ': these accounts only reach their own records, which their portal controls.',
            default => null,
        };
        return Role::present($role) + [
            'permissions' => $names,
            'permissionsVersion' => self::version($names),
            'permissionPortal' => $portal,
            'applicable' => $applicable,
            // Stored grants that take effect nowhere for this role (outside its portal or unknown).
            'ineffective' => $protected ? [] : array_values(array_diff($names, $applicable)),
            'sensitive' => RoleResolver::sensitive($names),
            'defaults' => $protected ? [] : PermissionCatalogue::defaults((string) $role['slug']),
            'manageable' => $reason === null,
            'reason' => $reason,
        ];
    }

    private static function isProtected(array $role): bool
    {
        return (bool) $role['is_protected'] || $role['slug'] === 'super_admin';
    }

    private static function guard(Request $request, array $role): void
    {
        if (self::isProtected($role)) {
            throw new HttpException(403, "{$role['name']} is a protected system role and its permissions can't be changed.", null, 'protected_role');
        }
        if (in_array((int) $role['id'], self::heldBy($request), true)) {
            throw new HttpException(403, "You hold the {$role['name']} role. Nobody can change the permissions of a role they hold.", null, 'own_role');
        }
    }

    /** @return array<string, mixed> the catalogue entry of a permission that also exists in the database */
    private static function known(string $name): array
    {
        $permission = PermissionCatalogue::get($name);
        if ($permission === null || !Permission::idsByName([$name])) {
            throw new HttpException(404, "There's no permission called {$name}.", null, 'unknown_permission');
        }
        return $permission;
    }

    /** @param list<string> $names */
    private static function assertNotReserved(array $names): void
    {
        if (array_filter($names, [PermissionCatalogue::class, 'isReserved'])) {
            throw new HttpException(422, 'Team and role management stay with the Super Admin.', ['permissions' => 'Team and role management stay with the Super Admin.'], 'reserved_permission');
        }
    }

    /** @param list<string> $added */
    private static function assertApplicable(array $role, array $added): void
    {
        $portal = PermissionCatalogue::portalOfRole((string) $role['portal']);
        $outside = array_values(array_filter($added, static fn (string $n) => !PermissionCatalogue::appliesTo($n, $portal)));
        if ($outside) {
            $where = PermissionCatalogue::PORTALS[$portal] ?? 'this role\'s portal';
            throw new HttpException(
                422,
                "These permissions don't apply to the {$where}, so {$role['name']} can't hold them: " . implode(', ', array_slice($outside, 0, 6)) . '.',
                ['permissions' => $outside],
                'permission_not_applicable',
            );
        }
    }

    /** @param list<string> $added */
    private static function assertConfirmed(Request $request, array $role, array $added): void
    {
        $sensitive = RoleResolver::sensitive($added);
        if ($sensitive && $request->input('confirm') !== true) {
            throw new HttpException(
                409,
                'This gives every ' . $role['name'] . ' account sensitive access (' . implode(', ', $sensitive) . '). Confirm to continue.',
                ['permissions' => $sensitive],
                'confirmation_required',
            );
        }
    }

    /** @return list<int> role ids the acting user holds: primary and every additional grant (granting or not) */
    private static function heldBy(Request $request): array
    {
        $uid = $request->userId();
        if (!$uid) {
            return [];
        }
        $ids = [(int) ($request->user['role_id'] ?? 0)];
        try {
            foreach (DB::all('SELECT role_id FROM user_roles WHERE user_id = ?', [$uid]) as $row) {
                $ids[] = (int) $row['role_id'];
            }
        } catch (PDOException $e) {
            if ($e->getCode() !== '42S02') {
                throw $e;
            }
        }
        return array_values(array_unique(array_filter($ids)));
    }
}
