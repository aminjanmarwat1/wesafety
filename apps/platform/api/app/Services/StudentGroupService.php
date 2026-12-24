<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;

/**
 * Student groups (cohorts, intakes, corporate batches). Students are linked through
 * student_group_members; deleting a group archives it (history and links are kept, but
 * archived groups no longer appear anywhere).
 */
final class StudentGroupService
{
    private const COLORS = ['blue', 'emerald', 'amber', 'violet', 'rose', 'cyan'];

    private const SELECT = "SELECT g.id, g.code, g.name, g.description, g.color, g.intake, g.status, g.created_at,
               (SELECT COUNT(*) FROM student_group_members m JOIN students s ON s.id = m.student_id
                 WHERE m.group_id = g.id AND s.deleted_at IS NULL) AS member_count,
               (SELECT COUNT(DISTINCT e.course_id) FROM student_group_members m
                  JOIN students s ON s.id = m.student_id AND s.deleted_at IS NULL
                  JOIN enrollments e ON e.student_id = s.id AND e.status <> 'cancelled'
                 WHERE m.group_id = g.id) AS courses_count
          FROM student_groups g";

    public static function list(Request $request): array
    {
        $where = ['g.deleted_at IS NULL'];
        $params = [];
        $q = trim((string) $request->query('q', ''));
        if ($q !== '') {
            $where[] = '(g.name LIKE :q1 OR g.description LIKE :q2 OR g.code LIKE :q3)';
            $like = '%' . addcslashes(mb_substr($q, 0, 80), '%_\\') . '%';
            $params += ['q1' => $like, 'q2' => $like, 'q3' => $like];
        }
        $rows = DB::all(self::SELECT . ' WHERE ' . implode(' AND ', $where) . ' ORDER BY g.created_at DESC, g.id DESC', $params);

        $inGroups = (int) DB::value(
            'SELECT COUNT(DISTINCT m.student_id) FROM student_group_members m
               JOIN student_groups g ON g.id = m.group_id JOIN students s ON s.id = m.student_id
              WHERE g.deleted_at IS NULL AND s.deleted_at IS NULL',
        );
        $students = (int) DB::value('SELECT COUNT(*) FROM students WHERE deleted_at IS NULL');
        return [
            'items' => array_map([self::class, 'present'], $rows),
            'stats' => [
                'total' => (int) DB::value('SELECT COUNT(*) FROM student_groups WHERE deleted_at IS NULL'),
                'active' => (int) DB::value("SELECT COUNT(*) FROM student_groups WHERE deleted_at IS NULL AND status = 'active'"),
                'studentsInGroups' => $inGroups,
                'unassigned' => max(0, $students - $inGroups),
            ],
        ];
    }

    /** Group, its members, the courses those members take, and the group's activity. */
    public static function show(string $code): array
    {
        $g = self::find($code);
        $members = DB::all(
            'SELECT s.student_code, s.full_name, s.email, s.phone, s.status, m.created_at AS added_at
               FROM student_group_members m JOIN students s ON s.id = m.student_id
              WHERE m.group_id = ? AND s.deleted_at IS NULL ORDER BY s.full_name LIMIT 1000',
            [(int) $g['id']],
        );
        $courses = DB::all(
            "SELECT c.code, c.title, c.short_title, COUNT(DISTINCT e.student_id) AS students
               FROM student_group_members m
               JOIN students s ON s.id = m.student_id AND s.deleted_at IS NULL
               JOIN enrollments e ON e.student_id = s.id AND e.status <> 'cancelled'
               JOIN courses c ON c.id = e.course_id
              WHERE m.group_id = ? GROUP BY c.id ORDER BY students DESC, c.title",
            [(int) $g['id']],
        );
        $activity = DB::all(
            "SELECT l.id, l.description, l.created_at, a.full_name AS actor
               FROM user_activity_logs l LEFT JOIN users a ON a.id = l.user_id
              WHERE l.target_type = 'student_group' AND l.target_id = ?
              ORDER BY l.created_at DESC, l.id DESC LIMIT 30",
            [(int) $g['id']],
        );
        return [
            'group' => self::present($g),
            'members' => array_map(static fn ($m) => [
                'id' => $m['student_code'], 'name' => $m['full_name'], 'email' => (string) $m['email'],
                'phone' => (string) $m['phone'], 'status' => $m['status'], 'addedAt' => AuthService::iso($m['added_at']),
            ], $members),
            'courses' => array_map(static fn ($c) => [
                'id' => $c['code'], 'title' => $c['title'], 'shortTitle' => $c['short_title'] ?: $c['title'], 'students' => (int) $c['students'],
            ], $courses),
            'activity' => array_map(static fn ($a) => [
                'id' => 'log-' . $a['id'],
                'text' => $a['description'] . ($a['actor'] ? " · by {$a['actor']}" : ''),
                'at' => AuthService::iso($a['created_at']),
            ], $activity),
        ];
    }

    public static function create(Request $request): array
    {
        $in = self::readInput($request);
        $errors = self::validate($in, null);
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        $id = DB::transaction(function () use ($in, $request): int {
            DB::query(
                'INSERT INTO student_groups (code, name, description, color, intake, created_by) VALUES (?, ?, ?, ?, ?, ?)',
                ['TMP-' . bin2hex(random_bytes(6)), $in['name'], $in['description'] ?: null, $in['color'], $in['intake'] ?: null, $request->userId() ?: null],
            );
            $id = DB::lastId();
            DB::query("UPDATE student_groups SET code = CONCAT('GRP-', 1000 + id) WHERE id = ?", [$id]);
            ActivityLogger::log($request, 'students.group_created', "Created group {$in['name']}", $id, null, null, 'student_group');
            return $id;
        });
        return self::present(DB::first(self::SELECT . ' WHERE g.id = ?', [$id]));
    }

    public static function update(Request $request, string $code): array
    {
        $g = self::find($code);
        $in = self::readInput($request);
        $errors = self::validate($in, $g);
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        DB::query(
            'UPDATE student_groups SET name = ?, description = ?, color = ?, intake = ? WHERE id = ?',
            [$in['name'], $in['description'] ?: null, $in['color'], $in['intake'] ?: null, (int) $g['id']],
        );
        $what = $in['name'] !== $g['name'] ? "Renamed group {$g['name']} to {$in['name']}" : "Updated group {$in['name']}";
        ActivityLogger::log($request, 'students.group_updated', $what, (int) $g['id'], null, null, 'student_group');
        return self::present(DB::first(self::SELECT . ' WHERE g.id = ?', [(int) $g['id']]));
    }

    /** Archives the group; members stay students, just without this group. */
    public static function archive(Request $request, string $code): array
    {
        $g = self::find($code);
        DB::query("UPDATE student_groups SET status = 'archived', deleted_at = ? WHERE id = ?", [DB::now(), (int) $g['id']]);
        ActivityLogger::log($request, 'students.group_archived', "Archived group {$g['name']}", (int) $g['id'], [
            'members' => (int) $g['member_count'],
        ], null, 'student_group');
        return ['id' => $g['code'], 'archived' => true];
    }

    /** POST /api/student-groups/{id}/members {studentIds[], exclusive?} */
    public static function addMembers(Request $request, string $code): array
    {
        $g = self::find($code);
        $ids = $request->input('studentIds');
        if (!is_array($ids) || !$ids || count($ids) > 500 || array_filter($ids, static fn ($v) => !is_string($v))) {
            throw HttpException::validation(['studentIds' => 'Choose between 1 and 500 students.']);
        }
        $marks = implode(',', array_fill(0, count($ids), '?'));
        $students = DB::all("SELECT id, student_code FROM students WHERE deleted_at IS NULL AND student_code IN ({$marks})", array_values($ids));
        if (!$students) {
            throw HttpException::validation(['studentIds' => 'None of the selected students were found.']);
        }
        $exclusive = (bool) $request->input('exclusive', false);
        $before = (int) $g['member_count'];
        DB::transaction(function () use ($request, $students, $g, $exclusive, $before): void {
            foreach ($students as $s) {
                StudentService::setGroup($request, (int) $s['id'], $g['code'], $exclusive);
            }
            $added = (int) DB::value(
                'SELECT COUNT(*) FROM student_group_members m JOIN students s ON s.id = m.student_id WHERE m.group_id = ? AND s.deleted_at IS NULL',
                [(int) $g['id']],
            ) - $before;
            if ($added > 0) {
                ActivityLogger::log($request, 'students.group_members_added', "Added {$added} student" . ($added === 1 ? '' : 's'), (int) $g['id'], null, null, 'student_group');
            }
        });
        return self::show($g['code']);
    }

    public static function removeMember(Request $request, string $code, string $studentCode): array
    {
        $g = self::find($code);
        $s = DB::first('SELECT id, full_name FROM students WHERE student_code = ? AND deleted_at IS NULL', [$studentCode]);
        if (!$s || !DB::value('SELECT 1 FROM student_group_members WHERE group_id = ? AND student_id = ?', [(int) $g['id'], (int) $s['id']])) {
            throw HttpException::notFound('That student is not in this group.');
        }
        DB::transaction(function () use ($request, $g, $s): void {
            DB::query('DELETE FROM student_group_members WHERE group_id = ? AND student_id = ?', [(int) $g['id'], (int) $s['id']]);
            ActivityLogger::log($request, 'students.group_removed', "Removed from group {$g['name']}", (int) $s['id'], ['group' => $g['name']], null, 'student');
            ActivityLogger::log($request, 'students.group_member_removed', "Removed {$s['full_name']}", (int) $g['id'], null, null, 'student_group');
        });
        return self::show($g['code']);
    }

    // ------------------------------------------------------------------ helpers

    private static function find(string $code): array
    {
        $g = preg_match('/^GRP-\d{1,10}$/', $code)
            ? DB::first(self::SELECT . ' WHERE g.code = ? AND g.deleted_at IS NULL', [$code])
            : null;
        return $g ?? throw HttpException::notFound('Group not found.');
    }

    private static function readInput(Request $request): array
    {
        return [
            'name' => preg_replace('/\s+/', ' ', $request->str('name')) ?? '',
            'description' => $request->str('description'),
            'color' => $request->str('color') ?: 'blue',
            'intake' => $request->str('intake'),
        ];
    }

    private static function validate(array $in, ?array $self): array
    {
        $e = [];
        if ($in['name'] === '') {
            $e['name'] = 'Group name is required.';
        } elseif (mb_strlen($in['name']) > 100) {
            $e['name'] = 'Keep the name under 100 characters.';
        } elseif (DB::value(
            'SELECT 1 FROM student_groups WHERE deleted_at IS NULL AND LOWER(name) = LOWER(?) AND id <> ?',
            [$in['name'], $self ? (int) $self['id'] : 0],
        )) {
            $e['name'] = 'A group with this name already exists.';
        }
        if (mb_strlen($in['description']) > 500) {
            $e['description'] = 'Keep the description under 500 characters.';
        }
        if (!in_array($in['color'], self::COLORS, true)) {
            $e['color'] = 'Choose a colour from the list.';
        }
        if ($in['intake'] !== '' && !isset(StudentService::INTAKES[$in['intake']])) {
            $e['intake'] = 'Choose an intake from the list.';
        }
        return $e;
    }

    public static function present(array $g): array
    {
        return [
            'id' => $g['code'],
            'name' => $g['name'],
            'description' => (string) $g['description'],
            'color' => $g['color'],
            'intake' => $g['intake'],
            'status' => $g['status'],
            'memberCount' => (int) $g['member_count'],
            'coursesCount' => (int) ($g['courses_count'] ?? 0),
            'createdAt' => AuthService::iso($g['created_at']),
        ];
    }
}
