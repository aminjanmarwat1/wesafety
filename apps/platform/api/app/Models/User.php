<?php

declare(strict_types=1);

namespace App\Models;

use App\Core\Database as DB;

/** users table. Reads never select password_hash except findForLogin / passwordHash. */
final class User
{
    public const SELECT = 'SELECT u.id, u.uuid, u.full_name, u.email, u.username, u.phone, u.must_change_password,
               u.profile_photo, u.role_id, u.department_id, u.job_title, u.employee_code, u.city, u.status,
               u.is_protected, u.last_login_at, u.last_activity_at, u.created_by, u.deleted_at,
               u.created_at, u.updated_at,
               r.slug AS role_slug, r.name AS role_name, r.portal AS role_portal, r.is_assignable AS role_assignable,
               d.name AS department_name, d.slug AS department_slug
          FROM users u
          JOIN roles r ON r.id = u.role_id
          LEFT JOIN departments d ON d.id = u.department_id';

    /** @return array<string, mixed>|null */
    public static function findById(int $id, bool $withDeleted = false): ?array
    {
        return DB::first(self::SELECT . ' WHERE u.id = ?' . ($withDeleted ? '' : ' AND u.deleted_at IS NULL'), [$id]);
    }

    /** @return array<string, mixed>|null */
    public static function findByUuid(string $uuid, bool $withDeleted = false): ?array
    {
        return DB::first(self::SELECT . ' WHERE u.uuid = ?' . ($withDeleted ? '' : ' AND u.deleted_at IS NULL'), [$uuid]);
    }

    /** Includes password_hash — only for verifying a sign-in. @return array<string, mixed>|null */
    public static function findForLogin(string $email): ?array
    {
        return DB::first(
            str_replace('SELECT u.id,', 'SELECT u.password_hash, u.id,', self::SELECT)
                . ' WHERE u.email = ? AND u.deleted_at IS NULL',
            [$email],
        );
    }

    /** Includes the credential hash only for verification while the caller holds the user lock. */
    public static function findForVerification(int $id): ?array
    {
        return DB::first(
            str_replace('SELECT u.id,', 'SELECT u.password_hash, u.id,', self::SELECT)
                . ' WHERE u.id = ? AND u.deleted_at IS NULL',
            [$id],
        );
    }

    public static function emailOwner(string $email): ?array
    {
        return DB::first('SELECT id, deleted_at FROM users WHERE email = ?', [$email]);
    }

    public static function usernameOwner(string $username): ?array
    {
        return DB::first('SELECT id, deleted_at FROM users WHERE username = ?', [$username]);
    }

    public static function updatePassword(int $id, string $hash, bool $mustChange): void
    {
        DB::query(
            'UPDATE users SET password_hash = ?, must_change_password = ? WHERE id = ?',
            [$hash, $mustChange ? 1 : 0, $id],
        );
    }

    public static function recordLogin(int $id): void
    {
        $now = DB::now();
        DB::query('UPDATE users SET last_login_at = ?, last_activity_at = ? WHERE id = ?', [$now, $now, $id]);
    }

    public static function touch(int $id): void
    {
        DB::query('UPDATE users SET last_activity_at = ? WHERE id = ?', [DB::now(), $id]);
    }

    public static function setStatus(int $id, string $status): void
    {
        DB::query('UPDATE users SET status = ? WHERE id = ?', [$status, $id]);
    }
}
