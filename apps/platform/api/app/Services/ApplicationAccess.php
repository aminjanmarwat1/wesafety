<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use PDOException;

/**
 * Application access (Stage 1.3.3, docs/architecture/PHASE_1_3_3_IMPLEMENTATION_REPORT.md).
 *
 * Which applications a user may open, decided on the server for every request — never by the browser.
 * Deny by default: an application is open to a user only when ALL of these hold:
 *   1. the application is active (not 'inactive', not 'not_ready');
 *   2. the user's effective roles open its portal (applications.portal) — a grant never adds role
 *      capabilities, so e.g. the Sales Agent portal can't be granted to a Support user;
 *   3. it is not revoked for this user (user_applications.access = 'revoke');
 *   4. it is granted: individually (user_applications.access = 'grant') or by default to one of the user's
 *      granting roles (role_applications). Permissions alone never open an application.
 * The Super Admin opens every application (protected: it can't be revoked or changed).
 *
 * The user's portal (Stage 1.3.1/1.3.2) is used through one application; if that application isn't open to
 * them, the API refuses their requests (AuthMiddleware) and sign-in is refused (AuthService).
 */
final class ApplicationAccess
{
    /** @var array<int, array<string, mixed>> per user id, for one request */
    private static array $cache = [];

    /**
     * @param array<string, mixed> $user a users row with role columns (User::SELECT)
     * @return array{
     *   available: bool,
     *   applications: list<array{slug: string, name: string, path: ?string, status: string, portal: ?string, access: bool, source: ?string, reason: ?string, override: ?string}>,
     *   allowed: list<string>,
     *   portalApp: ?array{slug: string, name: string},
     *   portalAllowed: bool
     * }
     */
    public static function resolve(array $user): array
    {
        $uid = (int) $user['id'];
        if (isset(self::$cache[$uid])) {
            return self::$cache[$uid];
        }
        $roles = RoleResolver::resolve($user);
        try {
            $apps = DB::all('SELECT id, slug, name, portal, base_path, status FROM applications ORDER BY sort_order, id');
        } catch (PDOException $e) {
            if ($e->getCode() !== '42S02') {
                throw $e;
            }
            // Code deployed before migration 029: application access isn't configured yet — keep the
            // previous behaviour (the user's portal decides), without inventing grants.
            return self::$cache[$uid] = ['available' => false, 'applications' => [], 'allowed' => [], 'portalApp' => null, 'portalAllowed' => true];
        }

        $grantingRoleIds = array_map(static fn (array $r) => $r['id'], array_values(array_filter($roles['roles'], static fn (array $r) => $r['granting'])));
        $defaults = [];
        if ($grantingRoleIds) {
            $marks = implode(',', array_fill(0, count($grantingRoleIds), '?'));
            foreach (DB::all("SELECT DISTINCT application_id FROM role_applications WHERE role_id IN ({$marks})", $grantingRoleIds) as $row) {
                $defaults[(int) $row['application_id']] = true;
            }
        }
        $overrides = [];
        foreach (DB::all('SELECT application_id, access FROM user_applications WHERE user_id = ?', [$uid]) as $row) {
            $overrides[(int) $row['application_id']] = (string) $row['access'];
        }

        $list = [];
        $allowed = [];
        $portalApp = null;
        foreach ($apps as $a) {
            $id = (int) $a['id'];
            $override = $overrides[$id] ?? null;
            if ($roles['superAdmin']) {
                [$access, $source, $reason] = [true, 'super_admin', null];
            } else {
                $reason = match (true) {
                    $a['status'] === 'not_ready' => 'not_ready',
                    $a['status'] !== 'active' => 'inactive',
                    $a['portal'] === null || !in_array($a['portal'], $roles['portals'], true) => 'role',
                    $override === 'revoke' => 'revoked',
                    $override === 'grant', isset($defaults[$id]) => null,
                    default => 'not_granted',
                };
                $access = $reason === null;
                $source = $access ? ($override === 'grant' ? 'granted' : 'role') : null;
            }
            $entry = [
                'slug' => (string) $a['slug'],
                'name' => (string) $a['name'],
                'path' => $a['base_path'] !== null ? (string) $a['base_path'] : null,
                'status' => (string) $a['status'],
                'portal' => $a['portal'] !== null ? (string) $a['portal'] : null,
                'access' => $access,
                'source' => $source,
                'reason' => $reason,
                'override' => $override,
            ];
            $list[] = $entry;
            if ($access) {
                $allowed[] = $entry['slug'];
            }
            if ($portalApp === null && $roles['portal'] !== null && $a['portal'] === $roles['portal'] && $a['status'] !== 'not_ready') {
                $portalApp = $entry;
            }
        }

        // The Super Admin always passes; anyone else needs the application behind their portal to be open.
        $portalAllowed = $roles['superAdmin'] || ($portalApp !== null && $portalApp['access']);
        return self::$cache[$uid] = [
            'available' => true,
            'applications' => $list,
            'allowed' => $allowed,
            'portalApp' => $portalApp === null ? null : ['slug' => $portalApp['slug'], 'name' => $portalApp['name']],
            'portalAllowed' => $portalAllowed,
        ];
    }

    public static function forget(int $userId): void
    {
        unset(self::$cache[$userId]);
    }

    /** The message for a user whose portal application isn't open to them. @param array<string, mixed> $resolved */
    public static function deniedMessage(array $resolved): string
    {
        $name = $resolved['portalApp']['name'] ?? 'this application';
        return "You don't have access to the {$name}. Contact your administrator if you need it.";
    }
}
