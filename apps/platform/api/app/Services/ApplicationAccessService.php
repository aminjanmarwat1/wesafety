<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Str;
use App\Models\User;

/**
 * Super Admin management of application access (Stage 1.3.3). Routes are `auth:super_admin` only.
 *
 * Rules (docs/architecture/PHASE_1_3_3_IMPLEMENTATION_REPORT.md):
 *   - The Super Admin's own access (and any protected account) can't be changed; nobody changes their own.
 *   - 'grant' only for an active application the user's roles can use (its portal is one of theirs): a grant
 *     never adds role capabilities. Applications that aren't ready can't be granted.
 *   - 'revoke' of the application behind the user's portal closes all their access: it needs {confirm: true}.
 *   - 'default' removes the user's override (back to their roles' defaults).
 *   - Every change is written to user_activity_logs with the access before and after.
 */
final class ApplicationAccessService
{
    public const ACCESS = ['grant', 'revoke', 'default'];

    /** GET /api/applications — the catalogue with each application's status and default roles. */
    public static function catalogue(): array
    {
        $rows = DB::all(
            "SELECT a.*,
                    (SELECT GROUP_CONCAT(r.slug ORDER BY r.id) FROM role_applications ra JOIN roles r ON r.id = ra.role_id WHERE ra.application_id = a.id) AS default_roles,
                    (SELECT COUNT(*) FROM user_applications ua WHERE ua.application_id = a.id AND ua.access = 'grant') AS grants,
                    (SELECT COUNT(*) FROM user_applications ua WHERE ua.application_id = a.id AND ua.access = 'revoke') AS revokes
               FROM applications a ORDER BY a.sort_order, a.id",
        );
        return array_map(static fn (array $a): array => [
            'slug' => $a['slug'],
            'name' => $a['name'],
            'description' => $a['description'],
            'portal' => $a['portal'],
            'path' => $a['base_path'],
            'status' => $a['status'],
            'defaultRoles' => $a['default_roles'] ? explode(',', (string) $a['default_roles']) : [],
            'grants' => (int) $a['grants'],
            'revokes' => (int) $a['revokes'],
        ], $rows);
    }

    /** GET /api/applications/users?q= — find accounts by name or e-mail (at most 10). */
    public static function users(Request $request): array
    {
        $q = trim((string) $request->query('q', ''));
        if (mb_strlen($q) < 2) {
            return [];
        }
        $like = '%' . addcslashes(mb_substr($q, 0, 80), '%_\\') . '%';
        $rows = DB::all(User::SELECT . ' WHERE u.deleted_at IS NULL AND (u.email LIKE ? OR u.full_name LIKE ?) ORDER BY u.full_name, u.id LIMIT 10', [$like, $like]);
        return array_map(static fn (array $u): array => [
            'id' => $u['uuid'],
            'name' => $u['full_name'],
            'email' => $u['email'],
            'roleName' => $u['role_name'],
            'status' => $u['status'],
            'protected' => self::isProtected($u),
        ], $rows);
    }

    /** GET /api/users/{id}/applications */
    public static function show(string $uuid): array
    {
        $user = self::target($uuid);
        $r = ApplicationAccess::resolve($user);
        $protected = self::isProtected($user);
        return [
            'user' => [
                'id' => $user['uuid'],
                'name' => $user['full_name'],
                'email' => $user['email'],
                'roleName' => $user['role_name'],
                'status' => $user['status'],
            ],
            'manageable' => !$protected,
            'reason' => $protected ? "The Super Admin's application access is protected and can't be changed." : null,
            'portalApplication' => $r['portalApp']['slug'] ?? null,
            'applications' => $r['applications'],
        ];
    }

    /** PUT /api/users/{id}/applications/{app} {access: grant|revoke|default, confirm?} */
    public static function update(Request $request, string $uuid, string $slug): array
    {
        $user = self::target($uuid);
        if (self::isProtected($user)) {
            throw new HttpException(403, "The Super Admin's application access is protected and can't be changed.", null, 'protected_account');
        }
        if ((int) $user['id'] === $request->userId()) {
            throw HttpException::forbidden("You can't change your own application access.");
        }
        $app = DB::first('SELECT * FROM applications WHERE slug = ?', [$slug]);
        if ($app === null) {
            throw HttpException::notFound('Application not found.');
        }
        $access = $request->str('access');
        if (!in_array($access, self::ACCESS, true)) {
            throw HttpException::validation(['access' => 'Choose grant, revoke or default.'], 'Choose grant, revoke or default.');
        }

        $before = self::entry($user, $slug);
        $roles = RoleResolver::resolve($user);
        $override = $before['override'];
        if ($access === 'grant') {
            if ($app['status'] === 'not_ready') {
                throw new HttpException(422, "The {$app['name']} isn't ready yet and can't be granted.", ['access' => 'Not ready.'], 'application_not_ready');
            }
            if ($app['status'] !== 'active') {
                throw new HttpException(422, "The {$app['name']} is switched off.", ['access' => 'Switched off.'], 'application_inactive');
            }
            if ($app['portal'] === null || !in_array($app['portal'], $roles['portals'], true)) {
                throw new HttpException(422, "{$user['full_name']}'s roles can't use the {$app['name']}. Granting access never adds a role.", ['access' => 'Not available for these roles.'], 'application_unavailable_for_role');
            }
            if ($override === 'grant') {
                throw new HttpException(409, "{$user['full_name']} already has the {$app['name']} granted.", null, 'already_granted');
            }
        } elseif ($access === 'revoke') {
            if ($override === 'revoke') {
                throw new HttpException(409, "The {$app['name']} is already revoked for {$user['full_name']}.", null, 'already_revoked');
            }
            $portalApp = ApplicationAccess::resolve($user)['portalApp']['slug'] ?? null;
            if ($portalApp === $slug && $before['access'] && $request->input('confirm') !== true) {
                throw new HttpException(409, "Revoking the {$app['name']} closes all of {$user['full_name']}'s access to the platform. Confirm to continue.", null, 'confirmation_required');
            }
        } elseif ($override === null) {
            throw new HttpException(409, "{$user['full_name']} has no individual setting for the {$app['name']}.", null, 'no_override');
        }

        DB::transaction(static function () use ($request, $user, $app, $access, $before, $slug): void {
            if ($access === 'default') {
                DB::query('DELETE FROM user_applications WHERE user_id = ? AND application_id = ?', [(int) $user['id'], (int) $app['id']]);
            } else {
                DB::query(
                    'INSERT INTO user_applications (user_id, application_id, access, assigned_by, assigned_at) VALUES (?, ?, ?, ?, ?)
                     ON DUPLICATE KEY UPDATE access = VALUES(access), assigned_by = VALUES(assigned_by), assigned_at = VALUES(assigned_at)',
                    [(int) $user['id'], (int) $app['id'], $access, $request->userId() ?: null, DB::now()],
                );
            }
            ApplicationAccess::forget((int) $user['id']);
            $after = self::entry($user, $slug);
            $action = ['grant' => 'applications.access_granted', 'revoke' => 'applications.access_revoked', 'default' => 'applications.access_reset'][$access];
            $text = ['grant' => 'Granted access to the', 'revoke' => 'Revoked access to the', 'default' => 'Reset to role defaults for the'][$access];
            ActivityLogger::log($request, $action, "{$text} {$app['name']}", (int) $user['id'], [
                'application' => $slug,
                'before' => ['access' => $before['access'], 'source' => $before['source'], 'override' => $before['override']],
                'after' => ['access' => $after['access'], 'source' => $after['source'], 'override' => $after['override']],
            ]);
        });
        ApplicationAccess::forget((int) $user['id']);
        return self::show($uuid);
    }

    /** One application's resolved state for a user. @param array<string, mixed> $user @return array<string, mixed> */
    private static function entry(array $user, string $slug): array
    {
        foreach (ApplicationAccess::resolve($user)['applications'] as $a) {
            if ($a['slug'] === $slug) {
                return $a;
            }
        }
        return ['access' => false, 'source' => null, 'override' => null];
    }

    /** @param array<string, mixed> $user */
    private static function isProtected(array $user): bool
    {
        return ($user['role_slug'] ?? '') === 'super_admin' || (bool) ($user['is_protected'] ?? false);
    }

    /** @return array<string, mixed> */
    private static function target(string $uuid): array
    {
        $user = Str::isUuid($uuid) ? User::findByUuid($uuid) : null;
        if ($user === null) {
            throw HttpException::notFound('User not found.');
        }
        return $user;
    }
}
