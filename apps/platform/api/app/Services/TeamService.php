<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Str;
use App\Helpers\Validator;
use App\Models\ActivityLog;
use App\Models\Department;
use App\Models\Role;
use App\Models\Session;
use App\Models\User;
use PDOException;

/**
 * Super Admin → Team. A "team member" is a user whose role is assignable from Team
 * (admin, sales_agent, support, finance, marketing). The Super Admin role is never
 * assignable, and protected accounts can't be changed, disabled or deleted here.
 */
final class TeamService
{
    private const STATUSES = ['active', 'inactive', 'pending'];
    private const PAGE_SIZES = [10, 20, 25, 50, 100];
    private const TEAM_SCOPE = 'r.is_assignable = 1 AND r.is_protected = 0 AND u.is_protected = 0';

    /** @return array<string, mixed> */
    public static function list(Request $request): array
    {
        $where = [self::TEAM_SCOPE, 'u.deleted_at IS NULL'];
        $params = [];

        $q = trim((string) $request->query('q', ''));
        if ($q !== '') {
            $where[] = '(u.full_name LIKE :q1 OR u.email LIKE :q2 OR u.username LIKE :q3 OR u.phone LIKE :q4 OR u.job_title LIKE :q5)';
            $like = '%' . addcslashes(mb_substr($q, 0, 80), '%_\\') . '%';
            foreach (['q1', 'q2', 'q3', 'q4', 'q5'] as $k) {
                $params[$k] = $like;
            }
        }
        $role = (string) $request->query('role', '');
        if ($role !== '' && $role !== 'all') {
            $where[] = 'r.slug = :role';
            $params['role'] = $role;
        }
        $department = (string) $request->query('department', '');
        if ($department !== '' && $department !== 'all') {
            $where[] = '(d.name = :dname OR d.slug = :dslug)';
            $params['dname'] = $department;
            $params['dslug'] = $department;
        }
        $status = (string) $request->query('status', '');
        if (in_array($status, self::STATUSES, true)) {
            $where[] = 'u.status = :status';
            $params['status'] = $status;
        }

        $dir = strtolower((string) $request->query('dir', '')) === 'desc' ? 'DESC' : 'ASC';
        $order = match ((string) $request->query('sort', 'name')) {
            'joined' => "u.created_at {$dir}, u.id {$dir}",
            'lastLogin' => "u.last_login_at IS NULL, u.last_login_at {$dir}, u.full_name ASC",
            'status' => "FIELD(u.status, 'active', 'pending', 'inactive', 'suspended') {$dir}, u.full_name ASC",
            default => "u.full_name {$dir}, u.id ASC",
        };

        $from = ' FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN departments d ON d.id = u.department_id
                 WHERE ' . implode(' AND ', $where);
        $total = (int) DB::value('SELECT COUNT(*)' . $from, $params);

        $perPage = (int) $request->query('per_page', '10');
        $perPage = in_array($perPage, self::PAGE_SIZES, true) ? $perPage : 10;
        $pages = max(1, (int) ceil($total / $perPage));
        $page = min(max(1, (int) $request->query('page', '1')), $pages);

        $rows = DB::all(
            User::SELECT . ' WHERE ' . implode(' AND ', $where) . " ORDER BY {$order} LIMIT :limit OFFSET :offset",
            $params + ['limit' => $perPage, 'offset' => ($page - 1) * $perPage],
        );

        return [
            'items' => array_map([self::class, 'present'], $rows),
            'pagination' => ['page' => $page, 'perPage' => $perPage, 'total' => $total, 'totalPages' => $pages],
            'summary' => self::summary(),
        ];
    }

    /** Counts across the whole team (ignores filters) for the KPI cards and role cards. */
    public static function summary(): array
    {
        $rows = DB::all(
            'SELECT r.slug, u.status, COUNT(*) AS n
               FROM users u JOIN roles r ON r.id = u.role_id
              WHERE ' . self::TEAM_SCOPE . ' AND u.deleted_at IS NULL
              GROUP BY r.slug, u.status',
        );
        $byStatus = array_fill_keys(self::STATUSES, 0);
        $byRole = array_fill_keys(Role::teamSlugs(), 0);
        $total = 0;
        foreach ($rows as $row) {
            $n = (int) $row['n'];
            $total += $n;
            $byStatus[$row['status']] = ($byStatus[$row['status']] ?? 0) + $n;
            $byRole[$row['slug']] = ($byRole[$row['slug']] ?? 0) + $n;
        }
        return ['total' => $total, 'byStatus' => $byStatus, 'byRole' => $byRole];
    }

    /** @return array{member: array<string, mixed>, activity: list<array<string, mixed>>, summary: array<string, int>} */
    public static function show(string $uuid): array
    {
        $user = self::findMember($uuid);
        return [
            'member' => self::present($user),
            'activity' => array_map([self::class, 'presentActivity'], ActivityLog::forUser((int) $user['id'])),
            'summary' => ActivityLog::summaryFor((int) $user['id']),
        ];
    }

    public static function create(Request $request): array
    {
        $input = self::readInput($request, true);
        $errors = self::validate($input, null, true);
        if ($errors) {
            throw HttpException::validation($errors);
        }
        $role = Role::assignable($input['role']);
        $department = Department::findByNameOrSlug($input['department']);

        $photo = $input['photo'] !== null ? PhotoStorage::storeDataUrl($input['photo']) : null;
        try {
            $id = DB::transaction(function () use ($input, $role, $department, $photo, $request): int {
                DB::query(
                    'INSERT INTO users (uuid, full_name, email, username, phone, password_hash, must_change_password,
                                        profile_photo, role_id, department_id, job_title, status, created_by)
                     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)',
                    [
                        Str::uuid(),
                        $input['name'],
                        $input['email'],
                        $input['username'],
                        $input['phone'],
                        password_hash($input['password'], PASSWORD_DEFAULT),
                        $photo,
                        (int) $role['id'],
                        (int) $department['id'],
                        $input['jobTitle'],
                        $input['status'],
                        $request->userId(),
                    ],
                );
                $id = DB::lastId();
                ActivityLogger::log($request, 'team.member_created', "Created {$input['name']} as {$role['name']}", $id, [
                    'role' => $role['slug'],
                    'department' => $department['name'],
                    'status' => $input['status'],
                ]);
                return $id;
            });
        } catch (PDOException $e) {
            PhotoStorage::delete($photo);
            throw self::duplicateOr($e);
        }
        return self::present(User::findById($id));
    }

    public static function update(Request $request, string $uuid): array
    {
        $user = self::findMember($uuid);
        self::guardNotSelf($request, $user);
        $input = self::readInput($request, false);
        $errors = self::validate($input, (int) $user['id'], false);
        if ($errors) {
            throw HttpException::validation($errors);
        }
        $role = Role::assignable($input['role']);
        $department = Department::findByNameOrSlug($input['department']);

        // Photo: unchanged URL keeps it, null removes it, a data URL replaces it.
        $photo = $user['profile_photo'];
        $newPhoto = null;
        if ($input['photo'] === null) {
            $photo = null;
        } elseif (str_starts_with($input['photo'], 'data:')) {
            $photo = $newPhoto = PhotoStorage::storeDataUrl($input['photo']);
        }

        $changes = [];
        $compare = [
            'name' => [$user['full_name'], $input['name']],
            'email' => [$user['email'], $input['email']],
            'phone' => [$user['phone'], $input['phone']],
            'department' => [$user['department_name'], $department['name']],
            'jobTitle' => [$user['job_title'], $input['jobTitle']],
            'role' => [$user['role_slug'], $role['slug']],
            'status' => [$user['status'], $input['status']],
            'photo' => [$user['profile_photo'], $photo],
        ];
        foreach ($compare as $field => [$from, $to]) {
            if ((string) $from !== (string) $to) {
                $changes[$field] = $field === 'photo' ? ['from' => (bool) $from, 'to' => (bool) $to] : ['from' => $from, 'to' => $to];
            }
        }

        try {
            DB::transaction(function () use ($user, $input, $role, $department, $photo, $changes, $request): void {
                DB::query(
                    'UPDATE users SET full_name = ?, email = ?, phone = ?, department_id = ?, job_title = ?,
                                      role_id = ?, status = ?, profile_photo = ? WHERE id = ?',
                    [
                        $input['name'],
                        $input['email'],
                        $input['phone'],
                        (int) $department['id'],
                        $input['jobTitle'],
                        (int) $role['id'],
                        $input['status'],
                        $photo,
                        (int) $user['id'],
                    ],
                );
                if (!$changes) {
                    return;
                }
                $id = (int) $user['id'];
                $labels = ['jobTitle' => 'job title'];
                $fields = array_map(static fn ($f) => $labels[$f] ?? $f, array_keys($changes));
                ActivityLogger::log($request, 'team.member_updated', 'Updated ' . implode(', ', $fields), $id, ['changes' => $changes]);
                if (isset($changes['role'])) {
                    $from = DB::value('SELECT name FROM roles WHERE slug = ?', [$changes['role']['from']]);
                    ActivityLogger::log($request, 'team.role_changed', "{$from} → {$role['name']}", $id, $changes['role']);
                    // Stage 1.3.2: additional roles that no longer apply to the new primary role are removed.
                    UserRoleService::afterPrimaryChange($request, $id);
                }
                if (isset($changes['status'])) {
                    self::logStatus($request, $id, $input['status'], $input['name']);
                }
            });
        } catch (PDOException $e) {
            PhotoStorage::delete($newPhoto);
            throw self::duplicateOr($e);
        }

        if ($photo !== $user['profile_photo']) {
            PhotoStorage::delete($user['profile_photo']);
        }
        if ($input['status'] !== 'active' || isset($changes['role'])) {
            // Losing access (or changing role) ends any open sessions straight away.
            Session::revokeAllFor((int) $user['id']);
        }
        return self::present(User::findById((int) $user['id']));
    }

    public static function setStatus(Request $request, string $uuid, string $status): array
    {
        $user = self::findMember($uuid);
        self::guardNotSelf($request, $user);
        if ($user['status'] !== $status) {
            User::setStatus((int) $user['id'], $status);
            self::logStatus($request, (int) $user['id'], $status, (string) $user['full_name']);
        }
        if ($status !== 'active') {
            Session::revokeAllFor((int) $user['id']);
        }
        return self::present(User::findById((int) $user['id']));
    }

    /**
     * Sets the temporary password the Super Admin chose, requires a new password at the
     * member's next sign-in and signs them out everywhere. The password is only hashed —
     * it's never stored, logged or sent back.
     * @return array{email: string, mustChangePassword: true, sessionsRevoked: int}
     */
    public static function resetPassword(Request $request, string $uuid): array
    {
        $user = self::findMember($uuid);
        self::guardNotSelf($request, $user);
        $temp = $request->text('temporaryPassword');
        if ($problem = Validator::password($temp, 'Set a temporary password.')) {
            throw HttpException::validation(['temporaryPassword' => $problem]);
        }

        $id = (int) $user['id'];
        $revoked = (int) DB::value(
            'SELECT COUNT(*) FROM user_sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?',
            [$id, DB::now()],
        );
        DB::transaction(function () use ($id, $temp, $revoked, $request): void {
            User::updatePassword($id, password_hash($temp, PASSWORD_DEFAULT), true);
            Session::revokeAllFor($id);
            ActivityLogger::log($request, 'team.password_reset', 'Password reset by administrator', $id, [
                'sessionsRevoked' => $revoked,
            ]);
        });
        return ['email' => (string) $user['email'], 'mustChangePassword' => true, 'sessionsRevoked' => $revoked];
    }

    public static function delete(Request $request, string $uuid): array
    {
        $any = Str::isUuid($uuid) ? User::findByUuid($uuid) : null;
        if ($any && ($any['is_protected'] || $any['role_slug'] === 'super_admin')) {
            throw HttpException::forbidden("The primary Super Admin account can't be deleted or disabled.");
        }
        $user = self::findMember($uuid);
        self::guardNotSelf($request, $user);
        DB::transaction(function () use ($user, $request): void {
            DB::query('UPDATE users SET deleted_at = ? WHERE id = ?', [DB::now(), (int) $user['id']]);
            Session::revokeAllFor((int) $user['id']);
            ActivityLogger::log($request, 'team.member_deleted', "Deleted {$user['full_name']}", (int) $user['id']);
        });
        return self::present($user);
    }

    public static function restore(Request $request, string $uuid): array
    {
        $user = Str::isUuid($uuid) ? User::findByUuid($uuid, true) : null;
        if (!$user || !$user['role_assignable'] || $user['is_protected']) {
            throw HttpException::notFound('Team member not found.');
        }
        if ($user['deleted_at'] !== null) {
            DB::query('UPDATE users SET deleted_at = NULL WHERE id = ?', [(int) $user['id']]);
            ActivityLogger::log($request, 'team.member_restored', "Restored {$user['full_name']}", (int) $user['id']);
        }
        return self::present(User::findById((int) $user['id']));
    }

    // -------------------------------------------------------------------- helpers

    /** A live (not deleted) team member, or 404. Super Admin / protected accounts are never found here. */
    private static function findMember(string $uuid): array
    {
        $user = Str::isUuid($uuid) ? User::findByUuid($uuid) : null;
        if (!$user || !$user['role_assignable'] || $user['is_protected'] || $user['role_slug'] === 'super_admin') {
            throw HttpException::notFound('Team member not found.');
        }
        return $user;
    }

    private static function guardNotSelf(Request $request, array $user): void
    {
        if ((int) $user['id'] === $request->userId()) {
            throw HttpException::forbidden("You can't change your own account from Team.");
        }
    }

    private static function logStatus(Request $request, int $id, string $status, string $name): void
    {
        [$action, $text] = match ($status) {
            'active' => ['team.member_activated', "Activated {$name}"],
            'inactive' => ['team.member_deactivated', "Deactivated {$name}"],
            default => ['team.member_status_changed', "Marked {$name} as {$status}"],
        };
        ActivityLogger::log($request, $action, $text, $id, ['status' => $status]);
    }

    /** @return array<string, mixed> */
    private static function readInput(Request $request, bool $creating): array
    {
        $photo = $request->input('photo');
        $input = [
            'name' => preg_replace('/\s+/', ' ', $request->str('name')) ?? '',
            'email' => mb_strtolower($request->str('email')),
            'phone' => $request->str('phone'),
            'department' => $request->str('department'),
            'jobTitle' => $request->str('jobTitle'),
            'role' => $request->str('role'),
            'status' => $request->str('status') ?: 'active',
            'photo' => is_string($photo) && $photo !== '' ? $photo : null,
        ];
        if ($creating) {
            $input['username'] = mb_strtolower($request->str('username'));
            $input['password'] = $request->text('password');
        }
        return $input;
    }

    /** @return array<string, string> */
    private static function validate(array $in, ?int $selfId, bool $creating): array
    {
        $e = array_filter([
            'name' => Validator::name($in['name']),
            'email' => Validator::email($in['email']),
            'phone' => Validator::phone($in['phone']),
        ]);
        if (!isset($e['email'])) {
            $owner = User::emailOwner($in['email']);
            if ($owner && (int) $owner['id'] !== $selfId) {
                $e['email'] = $owner['deleted_at'] ? 'This email belongs to a deleted account.' : 'Another account already uses this email.';
            }
        }
        if ($in['department'] === '') {
            $e['department'] = 'Choose a department.';
        } elseif (!Department::findByNameOrSlug($in['department'])) {
            $e['department'] = 'Choose a department from the list.';
        }
        if ($in['jobTitle'] === '') {
            $e['jobTitle'] = 'Job title is required.';
        } elseif (mb_strlen($in['jobTitle']) > 100) {
            $e['jobTitle'] = 'Keep the job title under 100 characters.';
        }
        if ($in['role'] === '') {
            $e['role'] = 'Choose a role.';
        } elseif (!Role::assignable($in['role'])) {
            $e['role'] = "That role can't be assigned.";
        }
        if (!in_array($in['status'], self::STATUSES, true)) {
            $e['status'] = 'Choose a status.';
        }
        if ($creating) {
            if ($u = Validator::username($in['username'])) {
                $e['username'] = $u;
            } elseif (User::usernameOwner($in['username'])) {
                $e['username'] = 'That username is taken.';
            }
            if ($p = Validator::password($in['password'])) {
                $e['password'] = $p;
            }
        }
        if ($in['photo'] !== null && !str_starts_with($in['photo'], 'data:') && !str_starts_with($in['photo'], self::filesBase())) {
            $e['photo'] = 'Upload a JPG, PNG or WebP image.';
        }
        return $e;
    }

    /** Turns a duplicate-key race into a field error; anything else is rethrown. */
    private static function duplicateOr(PDOException $e): \Throwable
    {
        if (($e->errorInfo[1] ?? null) === 1062) {
            $msg = $e->getMessage();
            if (str_contains($msg, 'uq_users_username')) {
                return HttpException::validation(['username' => 'That username is taken.']);
            }
            return HttpException::validation(['email' => 'Another account already uses this email.']);
        }
        return $e;
    }

    private static function filesBase(): string
    {
        return Config::get('app.base_path', '') . '/api/files/';
    }

    public static function photoUrl(array $user): ?string
    {
        $p = $user['profile_photo'] ?? null;
        return $p ? self::filesBase() . $p : null;
    }

    /** @return array<string, mixed> */
    public static function present(array $u): array
    {
        return [
            'id' => $u['uuid'],
            'name' => $u['full_name'],
            'email' => $u['email'],
            'phone' => (string) $u['phone'],
            'username' => (string) $u['username'],
            'role' => $u['role_slug'],
            'roleName' => $u['role_name'],
            'department' => $u['department_name'],
            'jobTitle' => (string) $u['job_title'],
            'status' => $u['status'],
            'photo' => self::photoUrl($u),
            'joinedAt' => AuthService::iso($u['created_at']),
            'lastLoginAt' => AuthService::iso($u['last_login_at']),
            'lastActivityAt' => AuthService::iso($u['last_activity_at']),
            'mustChangePassword' => (bool) $u['must_change_password'],
        ];
    }

    private const ACTIVITY_TITLES = [
        'auth.login' => 'Logged in',
        'auth.logout' => 'Logged out',
        'auth.login_failed' => 'Failed sign-in',
        'team.member_created' => 'Account created',
        'team.member_updated' => 'Profile updated',
        'team.role_changed' => 'Role changed',
        'team.role_granted' => 'Role added',
        'team.role_revoked' => 'Role removed',
        'applications.access_granted' => 'Application access granted',
        'applications.access_revoked' => 'Application access revoked',
        'applications.access_reset' => 'Application access reset to role defaults',
        'team.member_activated' => 'Account activated',
        'team.member_deactivated' => 'Account deactivated',
        'team.member_status_changed' => 'Status changed',
        'team.password_reset' => 'Password reset by administrator',
        'auth.password_changed' => 'Password changed',
        'auth.password_change_forced' => 'Forced password change completed',
        'auth.password_check_failed' => 'Incorrect password entered',
        'auth.registered' => 'Account registered',
        'auth.sessions_revoked' => 'Signed out other sessions',
        'account.preferences_updated' => 'Settings updated',
        'account.profile_updated' => 'Profile updated',
        'team.member_deleted' => 'Account deleted',
        'team.member_restored' => 'Account restored',
    ];

    /** @return array<string, mixed> */
    public static function presentActivity(array $log): array
    {
        $meta = $log['metadata'] ? (json_decode((string) $log['metadata'], true) ?: []) : [];
        $byOther = $log['target_id'] !== null && (int) $log['user_id'] !== (int) $log['target_id'];
        $detail = match ($log['action']) {
            'auth.login' => ($meta['device'] ?? 'Signed in') . ($log['ip_address'] ? " · {$log['ip_address']}" : ''),
            'auth.login_failed' => 'Wrong password or sign-in page',
            default => $log['description'],
        };
        if ($byOther && $log['actor_name'] && !str_starts_with($log['action'], 'auth.')) {
            $detail .= " · by {$log['actor_name']}";
        }
        return [
            'id' => 'log-' . $log['id'],
            'action' => $log['action'],
            'title' => self::ACTIVITY_TITLES[$log['action']] ?? ucfirst(str_replace(['.', '_'], ' ', (string) $log['action'])),
            'detail' => $detail,
            'at' => AuthService::iso($log['created_at']),
        ];
    }
}
