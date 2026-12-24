<?php

declare(strict_types=1);

namespace App\Models;

use App\Core\Database as DB;

final class Permission
{
    /** @return list<array<string, mixed>> */
    public static function all(): array
    {
        return DB::all('SELECT id, module, action, name, description FROM permissions ORDER BY id');
    }

    /** @return list<string> every permission name, in id order (what the Super Admin holds) */
    public static function allNames(): array
    {
        return array_column(DB::all('SELECT name FROM permissions ORDER BY id'), 'name');
    }

    /** @return array<string, string> name => description */
    public static function descriptions(): array
    {
        return array_column(DB::all('SELECT name, description FROM permissions'), 'description', 'name');
    }

    /** @return list<string> e.g. ["orders.view", "orders.create"] */
    public static function namesForRole(int $roleId): array
    {
        return array_column(DB::all(
            'SELECT p.name FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
              WHERE rp.role_id = ? ORDER BY p.id',
            [$roleId],
        ), 'name');
    }

    /** @param list<string> $names @return array<string, int> name => id (only names that exist) */
    public static function idsByName(array $names): array
    {
        if (!$names) {
            return [];
        }
        $marks = implode(',', array_fill(0, count($names), '?'));
        $rows = DB::all("SELECT id, name FROM permissions WHERE name IN ({$marks})", array_values($names));
        return array_column($rows, 'id', 'name');
    }

    /** @param list<int> $permissionIds */
    public static function replaceForRole(int $roleId, array $permissionIds): void
    {
        DB::query('DELETE FROM role_permissions WHERE role_id = ?', [$roleId]);
        foreach ($permissionIds as $pid) {
            DB::query('INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)', [$roleId, $pid]);
        }
    }

    public static function present(array $p): array
    {
        return [
            'id' => (int) $p['id'],
            'module' => $p['module'],
            'action' => $p['action'],
            'name' => $p['name'],
            'description' => $p['description'],
        ];
    }
}
