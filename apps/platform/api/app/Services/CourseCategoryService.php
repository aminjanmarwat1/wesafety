<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;

/** Course categories (`course_categories`): unique names, colour, description and order. */
final class CourseCategoryService
{
    private const SELECT = "SELECT cat.*,
               (SELECT COUNT(*) FROM courses c WHERE c.category_id = cat.id) AS course_count,
               (SELECT COUNT(*) FROM courses c WHERE c.category_id = cat.id AND c.status = 'active') AS active_count,
               (SELECT COUNT(DISTINCT e.student_id) FROM enrollments e JOIN courses c ON c.id = e.course_id
                 WHERE c.category_id = cat.id AND e.status <> 'cancelled') AS student_count,
               (SELECT COUNT(*) FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE c.category_id = cat.id) AS enrollment_count,
               (SELECT COALESCE(SUM(oi.total), 0) FROM order_items oi JOIN orders o ON o.id = oi.order_id AND o.status = 'paid'
                  JOIN courses c ON c.id = oi.course_id WHERE c.category_id = cat.id) AS revenue
          FROM course_categories cat";

    /** GET /api/course-categories */
    public static function list(): array
    {
        return array_map([self::class, 'present'], DB::all(self::SELECT . ' ORDER BY cat.sort_order, cat.name'));
    }

    /** POST /api/course-categories */
    public static function create(Request $request): array
    {
        $in = self::readInput($request, ['name' => '', 'description' => '', 'color' => 'slate', 'status' => 'active', 'sortOrder' => null]);
        $errors = self::validate($in, null);
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        $id = DB::transaction(function () use ($request, $in): int {
            $sort = $in['sortOrder'] ?? ((int) DB::value('SELECT COALESCE(MAX(sort_order), 0) FROM course_categories') + 10);
            DB::query(
                'INSERT INTO course_categories (name, slug, description, color, status, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
                [$in['name'], self::uniqueSlug($in['name'], null), $in['description'] ?: null, $in['color'], $in['status'], $sort],
            );
            $id = DB::lastId();
            ActivityLogger::log($request, 'courses.category_created', "Created course category {$in['name']}", $id, null, null, 'course_category');
            return $id;
        });
        return self::present(self::find((string) $id));
    }

    /** PUT /api/course-categories/{id} (partial) */
    public static function update(Request $request, string $id): array
    {
        $cat = self::find($id);
        $in = self::readInput($request, [
            'name' => $cat['name'], 'description' => (string) $cat['description'], 'color' => $cat['color'],
            'status' => $cat['status'], 'sortOrder' => (int) $cat['sort_order'],
        ]);
        $errors = self::validate($in, $cat);
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        DB::transaction(function () use ($request, $cat, $in): void {
            DB::query(
                'UPDATE course_categories SET name = ?, slug = ?, description = ?, color = ?, status = ?, sort_order = ? WHERE id = ?',
                [
                    $in['name'], $in['name'] === $cat['name'] ? $cat['slug'] : self::uniqueSlug($in['name'], (int) $cat['id']),
                    $in['description'] ?: null, $in['color'], $in['status'], $in['sortOrder'] ?? (int) $cat['sort_order'], (int) $cat['id'],
                ],
            );
            $what = $in['name'] !== $cat['name'] ? "Renamed course category {$cat['name']} to {$in['name']}" : "Updated course category {$in['name']}";
            ActivityLogger::log($request, 'courses.category_updated', $what, (int) $cat['id'], null, null, 'course_category');
        });
        return self::present(self::find($id));
    }

    /**
     * DELETE /api/course-categories/{id}?move_to={id} — a category with courses can only be
     * removed after its courses (including archived ones) move to another category.
     */
    public static function delete(Request $request, string $id): array
    {
        $cat = self::find($id);
        if (($rules = (int) DB::value('SELECT COUNT(*) FROM commission_rules WHERE category_id = ?', [(int) $cat['id']])) > 0) {
            throw new HttpException(409, "This category is used by {$rules} commission " . ($rules === 1 ? 'rule' : 'rules') . ' — change or delete those rules first.', null, 'category_in_use');
        }
        $count = (int) $cat['course_count'];
        $moveTo = (string) $request->query('move_to', '');
        $target = null;
        if ($count > 0) {
            $target = ctype_digit($moveTo) && (int) $moveTo !== (int) $cat['id']
                ? DB::first('SELECT id, name FROM course_categories WHERE id = ?', [(int) $moveTo])
                : null;
            if (!$target) {
                throw HttpException::validation(['moveTo' => "Choose another category for this category's courses."], 'Validation failed.');
            }
        }
        DB::transaction(function () use ($request, $cat, $count, $target): void {
            if ($target) {
                DB::query('UPDATE courses SET category_id = ?, updated_by = ? WHERE category_id = ?', [(int) $target['id'], $request->userId() ?: null, (int) $cat['id']]);
            }
            DB::query('DELETE FROM course_categories WHERE id = ?', [(int) $cat['id']]);
            ActivityLogger::log(
                $request, 'courses.category_deleted',
                "Deleted course category {$cat['name']}" . ($target ? " ({$count} " . ($count === 1 ? 'course' : 'courses') . " moved to {$target['name']})" : ''),
                (int) $cat['id'], null, null, 'course_category',
            );
        });
        return ['id' => (int) $cat['id'], 'deleted' => true, 'moved' => $count];
    }

    private static function readInput(Request $request, array $base): array
    {
        $body = $request->input();
        foreach (array_keys($base) as $key) {
            if (array_key_exists($key, $body)) {
                $v = $body[$key];
                $base[$key] = $key === 'sortOrder' ? $v : (is_scalar($v) ? trim((string) $v) : $v);
            }
        }
        return $base;
    }

    /** @return array<string, string> */
    private static function validate(array &$in, ?array $cat): array
    {
        $e = [];
        if (!is_string($in['name']) || $in['name'] === '') {
            $e['name'] = 'Category name is required.';
        } elseif (mb_strlen($in['name']) > 100) {
            $e['name'] = 'Keep the name under 100 characters.';
        } elseif (DB::value('SELECT 1 FROM course_categories WHERE name = ? AND id <> ?', [$in['name'], (int) ($cat['id'] ?? 0)])) {
            $e['name'] = 'A category with this name already exists.';
        }
        if (!is_string($in['description']) || mb_strlen($in['description']) > 500) {
            $e['description'] = 'Keep the description under 500 characters.';
        }
        if (!in_array($in['color'], CourseService::TONES, true)) {
            $e['color'] = 'Choose one of the listed colours.';
        }
        if (!in_array($in['status'], ['active', 'inactive'], true)) {
            $e['status'] = 'Choose Active or Inactive.';
        }
        $s = $in['sortOrder'];
        if ($s !== null && $s !== '') {
            if (!(is_int($s) || (is_string($s) && ctype_digit($s))) || (int) $s > 100000) {
                $e['sortOrder'] = 'Enter a position from 0 to 100,000.';
            } else {
                $in['sortOrder'] = (int) $s;
            }
        } else {
            $in['sortOrder'] = null;
        }
        return $e;
    }

    private static function uniqueSlug(string $name, ?int $exceptId): string
    {
        $base = trim((string) preg_replace('/[^a-z0-9]+/', '-', strtolower($name)), '-') ?: 'category';
        $base = substr($base, 0, 100);
        $slug = $base;
        for ($n = 2; DB::value('SELECT 1 FROM course_categories WHERE slug = ? AND id <> ?', [$slug, $exceptId ?? 0]); $n++) {
            $slug = "{$base}-{$n}";
        }
        return $slug;
    }

    public static function find(string $id): array
    {
        $row = ctype_digit($id) ? DB::first(self::SELECT . ' WHERE cat.id = ?', [(int) $id]) : null;
        if (!$row) {
            throw HttpException::notFound('Category not found.');
        }
        return $row;
    }

    public static function present(array $c): array
    {
        return [
            'id' => (int) $c['id'],
            'name' => $c['name'],
            'slug' => $c['slug'],
            'description' => (string) $c['description'],
            'color' => $c['color'],
            'status' => $c['status'],
            'sortOrder' => (int) $c['sort_order'],
            'courseCount' => (int) $c['course_count'],
            'activeCourseCount' => (int) $c['active_count'],
            'studentCount' => (int) $c['student_count'],
            'enrollmentCount' => (int) $c['enrollment_count'],
            'revenue' => (float) $c['revenue'],
            'createdAt' => AuthService::iso($c['created_at']),
            'updatedAt' => AuthService::iso($c['updated_at']),
        ];
    }
}
