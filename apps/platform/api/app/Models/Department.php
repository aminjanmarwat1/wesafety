<?php

declare(strict_types=1);

namespace App\Models;

use App\Core\Database as DB;

final class Department
{
    /** @return list<array<string, mixed>> */
    public static function active(): array
    {
        return DB::all("SELECT id, name, slug, description FROM departments WHERE status = 'active' ORDER BY id");
    }

    /** Matches the department's name ("Customer Support") or slug ("support"). */
    public static function findByNameOrSlug(string $value): ?array
    {
        return DB::first(
            "SELECT id, name, slug FROM departments WHERE status = 'active' AND (name = ? OR slug = ?)",
            [$value, $value],
        );
    }
}
