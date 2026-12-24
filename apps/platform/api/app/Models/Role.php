<?php

declare(strict_types=1);

namespace App\Models;

use App\Core\Database as DB;

final class Role
{
    private const SELECT = 'SELECT r.id, r.name, r.slug, r.description, r.is_system_role, r.is_protected,
               r.is_assignable, r.portal, r.status, r.created_at, r.updated_at,
               (SELECT COUNT(*) FROM users u WHERE u.role_id = r.id AND u.deleted_at IS NULL) AS users_count
          FROM roles r';

    /** @return list<array<string, mixed>> */
    public static function all(): array
    {
        return DB::all(self::SELECT . ' ORDER BY r.id');
    }

    /** Numeric id or slug ("sales_agent"). @return array<string, mixed>|null */
    public static function find(string $idOrSlug): ?array
    {
        return ctype_digit($idOrSlug)
            ? DB::first(self::SELECT . ' WHERE r.id = ?', [(int) $idOrSlug])
            : DB::first(self::SELECT . ' WHERE r.slug = ?', [$idOrSlug]);
    }

    /** A role Team management may assign (never super_admin). @return array<string, mixed>|null */
    public static function assignable(string $slug): ?array
    {
        return DB::first(
            "SELECT id, slug, name FROM roles WHERE slug = ? AND is_assignable = 1 AND is_protected = 0 AND status = 'active'",
            [$slug],
        );
    }

    /** @return list<string> slugs of roles managed under Team */
    public static function teamSlugs(): array
    {
        return array_column(DB::all('SELECT slug FROM roles WHERE is_assignable = 1 AND is_protected = 0 ORDER BY id'), 'slug');
    }

    public static function present(array $r): array
    {
        return [
            'id' => (int) $r['id'],
            'name' => $r['name'],
            'slug' => $r['slug'],
            'description' => $r['description'],
            'isSystemRole' => (bool) $r['is_system_role'],
            'isProtected' => (bool) $r['is_protected'],
            'isAssignable' => (bool) $r['is_assignable'],
            'portal' => $r['portal'],
            'status' => $r['status'],
            'usersCount' => (int) $r['users_count'],
        ];
    }
}
