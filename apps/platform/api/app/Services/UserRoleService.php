<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Str;
use App\Models\User;
use PDOException;

/**
 * Additional roles for team members (Stage 1.3.2), managed by the Super Admin only (routes use
 * `auth:super_admin` + team.view / team.edit, as the rest of Team does).
 *
 * Rules (documented in docs/architecture/PHASE_1_3_2_IMPLEMENTATION_REPORT.md):
 *   - Targets are Team members (assignable, unprotected primary role; never a Super Admin), never yourself.
 *   - Additional roles are added only to Admin-portal accounts (Admin, Support, Finance, Marketing) and only
 *     Admin-portal roles can be added: one account never mixes a payee role (Sales Agent, Affiliate) with
 *     staff approval permissions (segregation of duties). The Super Admin role can never be added.
 *   - A role is added once (unique key); the primary role can't be added again or removed here.
 *   - Adding a role that brings sensitive permissions (RoleResolver::SENSITIVE_ACTIONS) needs {confirm: true}.
 *   - The last active account holding the Admin role keeps it.
 *   - Every change is written to user_activity_logs with the resulting role set.
 */
final class UserRoleService
{
    /** GET /api/team/{id}/roles */
    public static function show(string $uuid): array
    {
        return self::present(self::member($uuid));
    }

    /** POST /api/team/{id}/roles {role, confirm?} */
    public static function grant(Request $request, string $uuid): array
    {
        $user = self::member($uuid);
        self::guardNotSelf($request, $user);
        if (PortalAccess::appFor((string) $user['role_portal']) !== PortalAccess::ADMIN) {
            throw new HttpException(422, self::UNSUPPORTED, ['role' => self::UNSUPPORTED], 'multi_role_unsupported');
        }
        $slug = $request->str('role');
        $role = $slug === '' ? null : DB::first('SELECT * FROM roles WHERE slug = ?', [$slug]);
        if ($role === null) {
            throw HttpException::validation(['role' => 'Choose a role to add.'], 'Choose a role to add.');
        }
        if ((int) $role['id'] === (int) $user['role_id']) {
            throw new HttpException(409, "{$role['name']} is already this member's primary role.", null, 'duplicate_role');
        }
        if ($role['status'] !== 'active') {
            throw HttpException::validation(['role' => "The {$role['name']} role is disabled and can't be added."], "The {$role['name']} role is disabled and can't be added.");
        }
        if (!self::addable($role)) {
            throw HttpException::validation(['role' => "{$role['name']} can't be added as an additional role. Only Admin-portal roles (Admin, Support, Finance, Marketing) can."], "{$role['name']} can't be added as an additional role.");
        }
        if (DB::value('SELECT 1 FROM user_roles WHERE user_id = ? AND role_id = ?', [(int) $user['id'], (int) $role['id']])) {
            throw new HttpException(409, "{$user['full_name']} already has the {$role['name']} role.", null, 'duplicate_role');
        }

        $before = RoleResolver::resolve($user);
        $gained = array_values(array_diff(RoleResolver::permissionsFor([(int) $role['id']]), $before['permissions']));
        $gained = array_values(array_filter($gained, static fn (string $p) => !in_array(explode('.', $p, 2)[0], RoleService::RESERVED_MODULES, true)));
        $sensitive = RoleResolver::sensitive($gained);
        if ($sensitive && $request->input('confirm') !== true) {
            throw new HttpException(
                409,
                "Adding {$role['name']} grants sensitive permissions. Confirm to continue.",
                ['permissions' => implode(', ', $sensitive)],
                'confirmation_required',
            );
        }

        try {
            DB::transaction(static function () use ($request, $user, $role, $gained, $sensitive): void {
                DB::query(
                    'INSERT INTO user_roles (user_id, role_id, assigned_by, assigned_at) VALUES (?, ?, ?, ?)',
                    [(int) $user['id'], (int) $role['id'], $request->userId() ?: null, DB::now()],
                );
                RoleResolver::forget((int) $user['id']);
                $after = RoleResolver::resolve($user);
                ActivityLogger::log($request, 'team.role_granted', "Added the {$role['name']} role", (int) $user['id'], [
                    'role' => $role['slug'],
                    'roles' => $after['effective'],
                    'portals' => $after['portals'],
                    'permissionsAdded' => count($gained),
                    'sensitive' => $sensitive,
                ]);
            });
        } catch (PDOException $e) {
            if (str_starts_with((string) $e->getCode(), '23')) { // unique key: a parallel request added it first
                throw new HttpException(409, "{$user['full_name']} already has the {$role['name']} role.", null, 'duplicate_role');
            }
            throw $e;
        } finally {
            RoleResolver::forget((int) $user['id']);
        }
        return self::present(self::member($uuid));
    }

    /** DELETE /api/team/{id}/roles/{role} */
    public static function revoke(Request $request, string $uuid, string $slug): array
    {
        $user = self::member($uuid);
        self::guardNotSelf($request, $user);
        $role = DB::first('SELECT * FROM roles WHERE slug = ?', [$slug]);
        if ($role === null) {
            throw HttpException::notFound('Role not found.');
        }
        if ((int) $role['id'] === (int) $user['role_id']) {
            throw new HttpException(409, "{$role['name']} is this member's primary role. Change it with Edit.", null, 'primary_role');
        }
        if (!DB::value('SELECT 1 FROM user_roles WHERE user_id = ? AND role_id = ?', [(int) $user['id'], (int) $role['id']])) {
            throw new HttpException(404, "{$user['full_name']} doesn't have the {$role['name']} role.", null, 'role_not_assigned');
        }
        if ($role['slug'] === 'admin' && !self::otherActiveAdmin((int) $user['id'], (int) $role['id'])) {
            throw new HttpException(409, 'This is the last active account with the Admin role. Give the Admin role to someone else first.', null, 'last_admin');
        }
        $before = RoleResolver::resolve($user);
        DB::transaction(static function () use ($request, $user, $role, $before): void {
            DB::query('DELETE FROM user_roles WHERE user_id = ? AND role_id = ?', [(int) $user['id'], (int) $role['id']]);
            RoleResolver::forget((int) $user['id']);
            $after = RoleResolver::resolve($user);
            ActivityLogger::log($request, 'team.role_revoked', "Removed the {$role['name']} role", (int) $user['id'], [
                'role' => $role['slug'],
                'roles' => $after['effective'],
                'portals' => $after['portals'],
                'permissionsRemoved' => count(array_diff($before['permissions'], $after['permissions'])),
            ]);
        });
        RoleResolver::forget((int) $user['id']);
        return self::present(self::member($uuid));
    }

    /**
     * After a primary-role change (TeamService::update): drop grants that are now the primary role or open
     * another portal than the new primary, so the table never keeps grants that can't apply.
     */
    public static function afterPrimaryChange(Request $request, int $userId): void
    {
        $user = User::findById($userId);
        if ($user === null) {
            return;
        }
        $primaryApp = PortalAccess::appFor((string) $user['role_portal']);
        foreach (DB::all('SELECT r.id, r.slug, r.name, r.portal FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?', [$userId]) as $r) {
            if ((int) $r['id'] === (int) $user['role_id'] || PortalAccess::appFor((string) $r['portal']) !== $primaryApp || $primaryApp !== PortalAccess::ADMIN) {
                DB::query('DELETE FROM user_roles WHERE user_id = ? AND role_id = ?', [$userId, (int) $r['id']]);
                ActivityLogger::log($request, 'team.role_revoked', "Removed the {$r['name']} role (primary role changed)", $userId, [
                    'role' => $r['slug'],
                    'reason' => 'primary_role_changed',
                ]);
            }
        }
        RoleResolver::forget($userId);
    }

    private const UNSUPPORTED = 'Additional roles can only be added to Admin-portal accounts (Admin, Support, Finance, Marketing). '
        . 'Combining a Sales Agent or Affiliate with staff roles is not supported (segregation of duties).';

    /** A role the Super Admin may add as an additional role. @param array<string, mixed> $role */
    private static function addable(array $role): bool
    {
        return $role['status'] === 'active'
            && (bool) $role['is_assignable']
            && !(bool) $role['is_protected']
            && $role['slug'] !== 'super_admin'
            && PortalAccess::appFor((string) $role['portal']) === PortalAccess::ADMIN;
    }

    /** Another active account (primary or additional) with the Admin role. */
    private static function otherActiveAdmin(int $userId, int $adminRoleId): bool
    {
        return (int) DB::value(
            "SELECT COUNT(DISTINCT u.id) FROM users u
               LEFT JOIN user_roles ur ON ur.user_id = u.id AND ur.role_id = ?
              WHERE u.id <> ? AND u.status = 'active' AND u.deleted_at IS NULL
                AND (u.role_id = ? OR ur.id IS NOT NULL)",
            [$adminRoleId, $userId, $adminRoleId],
        ) > 0;
    }

    /** A Team member: assignable, unprotected primary role; never a Super Admin. @return array<string, mixed> */
    private static function member(string $uuid): array
    {
        $user = Str::isUuid($uuid) ? User::findByUuid($uuid) : null;
        if (!$user || !$user['role_assignable'] || $user['is_protected'] || $user['role_slug'] === 'super_admin') {
            throw HttpException::notFound('Team member not found.');
        }
        return $user;
    }

    /** @param array<string, mixed> $user */
    private static function guardNotSelf(Request $request, array $user): void
    {
        if ((int) $user['id'] === $request->userId()) {
            throw HttpException::forbidden("You can't change your own roles.");
        }
    }

    /** @param array<string, mixed> $user @return array<string, mixed> */
    private static function present(array $user): array
    {
        $r = RoleResolver::resolve($user);
        $modules = [];
        foreach ($r['permissions'] as $p) {
            [$module, $action] = array_pad(explode('.', $p, 2), 2, '');
            $modules[$module][] = $action;
        }
        $supported = PortalAccess::appFor((string) $user['role_portal']) === PortalAccess::ADMIN;
        $held = array_map(static fn (array $x) => $x['id'], $r['roles']);
        $assignable = [];
        if ($supported) {
            foreach (DB::all('SELECT * FROM roles ORDER BY id') as $role) {
                if (!self::addable($role) || in_array((int) $role['id'], $held, true)) {
                    continue;
                }
                $gained = array_values(array_diff(RoleResolver::permissionsFor([(int) $role['id']]), $r['permissions']));
                $gained = array_values(array_filter($gained, static fn (string $p) => !in_array(explode('.', $p, 2)[0], RoleService::RESERVED_MODULES, true)));
                $assignable[] = ['slug' => $role['slug'], 'name' => $role['name'], 'adds' => $gained, 'sensitive' => RoleResolver::sensitive($gained)];
            }
        }
        return [
            'member' => ['id' => $user['uuid'], 'name' => $user['full_name'], 'email' => $user['email']],
            'roles' => array_map(static fn (array $x) => [
                'slug' => $x['slug'],
                'name' => $x['name'],
                'portal' => $x['portal'],
                'primary' => $x['primary'],
                'active' => $x['active'],
                'granting' => $x['granting'],
                'reason' => $x['reason'],
                'assignedAt' => $x['assignedAt'],
            ], $r['roles']),
            'portals' => $r['portals'],
            'permissions' => ['total' => count($r['permissions']), 'modules' => $modules, 'sensitive' => RoleResolver::sensitive($r['permissions'])],
            'assignable' => $assignable,
            'multiRole' => ['supported' => $supported, 'reason' => $supported ? null : self::UNSUPPORTED],
        ];
    }
}
