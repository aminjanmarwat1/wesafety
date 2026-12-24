<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Validator;

/** Trainers assigned to courses (`course_instructors`, linked by courses.instructor_id). */
final class CourseInstructorService
{
    private const SELECT = "SELECT i.*,
               (SELECT COUNT(*) FROM courses c WHERE c.instructor_id = i.id) AS course_count,
               (SELECT COUNT(*) FROM courses c WHERE c.instructor_id = i.id AND c.status = 'active') AS active_count,
               (SELECT COUNT(DISTINCT e.student_id) FROM enrollments e JOIN courses c ON c.id = e.course_id
                 WHERE c.instructor_id = i.id AND e.status <> 'cancelled') AS student_count
          FROM course_instructors i";

    /** GET /api/course-instructors */
    public static function list(): array
    {
        $rows = DB::all(self::SELECT . ' ORDER BY i.name');
        $courses = [];
        foreach (DB::all(
            "SELECT c.instructor_id, c.id, c.title, c.status, cat.name AS category
               FROM courses c LEFT JOIN course_categories cat ON cat.id = c.category_id
              WHERE c.instructor_id IS NOT NULL ORDER BY c.title",
        ) as $c) {
            $courses[(int) $c['instructor_id']][] = $c;
        }
        return array_map(static fn ($r) => self::present($r, $courses[(int) $r['id']] ?? []), $rows);
    }

    /** POST /api/course-instructors */
    public static function create(Request $request): array
    {
        $in = self::readInput($request, ['name' => '', 'title' => '', 'email' => '', 'bio' => '', 'rating' => null, 'status' => 'active']);
        $errors = self::validate($in, null);
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        $id = DB::transaction(function () use ($request, $in): int {
            DB::query(
                'INSERT INTO course_instructors (name, title, email, bio, rating, status) VALUES (?, ?, ?, ?, ?, ?)',
                [$in['name'], $in['title'] ?: null, $in['email'] ?: null, $in['bio'] ?: null, $in['rating'], $in['status']],
            );
            $id = DB::lastId();
            ActivityLogger::log($request, 'courses.instructor_created', "Added instructor {$in['name']}", $id, null, null, 'course_instructor');
            return $id;
        });
        return self::show((string) $id);
    }

    /** PUT /api/course-instructors/{id} (partial) */
    public static function update(Request $request, string $id): array
    {
        $row = self::find($id);
        $in = self::readInput($request, [
            'name' => $row['name'], 'title' => (string) $row['title'], 'email' => (string) $row['email'],
            'bio' => (string) $row['bio'], 'rating' => $row['rating'] === null ? null : (float) $row['rating'], 'status' => $row['status'],
        ]);
        $errors = self::validate($in, $row);
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        DB::transaction(function () use ($request, $row, $in): void {
            DB::query(
                'UPDATE course_instructors SET name = ?, title = ?, email = ?, bio = ?, rating = ?, status = ? WHERE id = ?',
                [$in['name'], $in['title'] ?: null, $in['email'] ?: null, $in['bio'] ?: null, $in['rating'], $in['status'], (int) $row['id']],
            );
            ActivityLogger::log($request, 'courses.instructor_updated', "Updated instructor {$in['name']}", (int) $row['id'], null, null, 'course_instructor');
        });
        return self::show($id);
    }

    /** DELETE /api/course-instructors/{id} — only when no course is assigned to them. */
    public static function delete(Request $request, string $id): array
    {
        $row = self::find($id);
        $count = (int) $row['course_count'];
        if ($count > 0) {
            throw new HttpException(
                409,
                "{$row['name']} teaches {$count} " . ($count === 1 ? 'course' : 'courses') . '. Assign another instructor to those courses first, or mark this instructor inactive.',
                null,
                'instructor_in_use',
            );
        }
        DB::transaction(function () use ($request, $row): void {
            DB::query('DELETE FROM course_instructors WHERE id = ?', [(int) $row['id']]);
            ActivityLogger::log($request, 'courses.instructor_deleted', "Removed instructor {$row['name']}", (int) $row['id'], null, null, 'course_instructor');
        });
        return ['id' => (int) $row['id'], 'deleted' => true];
    }

    private static function show(string $id): array
    {
        $row = self::find($id);
        $courses = DB::all(
            'SELECT c.instructor_id, c.id, c.title, c.status, cat.name AS category FROM courses c
               LEFT JOIN course_categories cat ON cat.id = c.category_id WHERE c.instructor_id = ? ORDER BY c.title',
            [(int) $row['id']],
        );
        return self::present($row, $courses);
    }

    private static function readInput(Request $request, array $base): array
    {
        $body = $request->input();
        foreach (array_keys($base) as $key) {
            if (array_key_exists($key, $body)) {
                $v = $body[$key];
                $base[$key] = $key === 'rating' ? (($v === '' || $v === null) ? null : $v) : (is_scalar($v) ? trim((string) $v) : $v);
            }
        }
        return $base;
    }

    /** @return array<string, string> */
    private static function validate(array &$in, ?array $row): array
    {
        $e = [];
        if (!is_string($in['name']) || $in['name'] === '') {
            $e['name'] = 'Instructor name is required.';
        } elseif (mb_strlen($in['name']) > 120) {
            $e['name'] = 'Keep the name under 120 characters.';
        }
        if (!is_string($in['title']) || mb_strlen($in['title']) > 120) {
            $e['title'] = 'Keep the role under 120 characters.';
        }
        if (!is_string($in['bio']) || mb_strlen($in['bio']) > 500) {
            $e['bio'] = 'Keep the bio under 500 characters.';
        }
        if (!is_string($in['email'])) {
            $e['email'] = 'Enter a valid email address.';
        } elseif ($in['email'] !== '') {
            $in['email'] = strtolower($in['email']);
            if ($msg = Validator::email($in['email'])) {
                $e['email'] = $msg;
            } elseif (DB::value('SELECT 1 FROM course_instructors WHERE email = ? AND id <> ?', [$in['email'], (int) ($row['id'] ?? 0)])) {
                $e['email'] = 'Another instructor already uses this email.';
            }
        }
        if ($in['rating'] !== null) {
            if (!is_numeric($in['rating']) || (float) $in['rating'] < 0 || (float) $in['rating'] > 5) {
                $e['rating'] = 'Enter a rating from 0 to 5.';
            } else {
                $in['rating'] = round((float) $in['rating'], 1);
            }
        }
        if (!in_array($in['status'], ['active', 'inactive'], true)) {
            $e['status'] = 'Choose Active or Inactive.';
        }
        return $e;
    }

    public static function find(string $id): array
    {
        $row = ctype_digit($id) ? DB::first(self::SELECT . ' WHERE i.id = ?', [(int) $id]) : null;
        if (!$row) {
            throw HttpException::notFound('Instructor not found.');
        }
        return $row;
    }

    private static function present(array $r, array $courses): array
    {
        return [
            'id' => (int) $r['id'],
            'name' => $r['name'],
            'title' => (string) $r['title'],
            'email' => (string) $r['email'],
            'bio' => (string) $r['bio'],
            'rating' => $r['rating'] === null ? null : (float) $r['rating'],
            'status' => $r['status'],
            'courseCount' => (int) $r['course_count'],
            'activeCourseCount' => (int) $r['active_count'],
            'studentCount' => (int) $r['student_count'],
            'categories' => array_values(array_unique(array_filter(array_map(static fn ($c) => $c['category'], $courses)))),
            'courses' => array_map(static fn ($c) => ['id' => (int) $c['id'], 'title' => $c['title'], 'status' => $c['status']], $courses),
            'createdAt' => AuthService::iso($r['created_at']),
        ];
    }
}
