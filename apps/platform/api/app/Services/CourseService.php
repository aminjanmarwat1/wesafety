<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Intakes;
use App\Helpers\Str;
use App\Middleware\PermissionMiddleware;

/**
 * The course catalogue (`courses`). Courses are referenced everywhere by their database id;
 * the course code is a protected identifier (set once, never changed) that the Student
 * module also uses. Statuses: draft → active ⇄ inactive, any → archived. Only active
 * courses take new enrollments; archived ones stay valid for history. A course is only ever
 * physically deleted when nothing (enrollments, orders, links, rules, leads) refers to it.
 */
final class CourseService
{
    public const STATUSES = ['draft', 'active', 'inactive', 'archived'];
    public const LEVELS = ['beginner', 'intermediate', 'advanced', 'all_levels'];
    public const MODES = ['online', 'live_virtual', 'classroom', 'blended'];
    public const UNITS = ['hours', 'days', 'weeks', 'months'];
    public const TONES = ['blue', 'emerald', 'amber', 'violet', 'rose', 'cyan', 'slate'];
    public const CURRENCIES = ['PKR', 'USD', 'GBP', 'EUR', 'AED', 'SAR'];
    private const PAGE_SIZES = [10, 20, 25, 50, 100];
    private const MAX_PRICE = 99999999;

    /** Every catalogue field the API accepts (camelCase) => column. */
    private const FIELDS = [
        'title' => 'title', 'shortTitle' => 'short_title', 'shortDescription' => 'short_description',
        'description' => 'description', 'learningOutcomes' => 'learning_outcomes', 'modules' => 'modules',
        'categoryId' => 'category_id', 'instructorId' => 'instructor_id', 'level' => 'level',
        'deliveryMode' => 'delivery_mode', 'language' => 'language', 'durationValue' => 'duration_value',
        'durationUnit' => 'duration_unit', 'durationHours' => 'duration_hours', 'awardingBody' => 'awarding_body',
        'certificate' => 'certificate', 'intakes' => 'intakes', 'price' => 'price', 'salePrice' => 'sale_price',
        'currency' => 'currency', 'installments' => 'installments', 'commissionRate' => 'commission_rate',
        'loyaltyPoints' => 'loyalty_points', 'featured' => 'featured', 'coverTone' => 'cover_tone',
        'sortOrder' => 'sort_order',
    ];

    private const SELECT = "SELECT c.*, cat.name AS category_name, cat.color AS category_color,
               i.name AS instructor_name, i.title AS instructor_title, i.bio AS instructor_bio, i.email AS instructor_email,
               COALESCE(es.enrollments, 0) AS enrollments_count, COALESCE(es.students, 0) AS students_count,
               COALESCE(rv.revenue, 0) AS revenue
          FROM courses c
          LEFT JOIN course_categories cat ON cat.id = c.category_id
          LEFT JOIN course_instructors i ON i.id = c.instructor_id
          LEFT JOIN (SELECT course_id, COUNT(*) AS enrollments,
                            COUNT(DISTINCT CASE WHEN status <> 'cancelled' THEN student_id END) AS students
                       FROM enrollments GROUP BY course_id) es ON es.course_id = c.id
          LEFT JOIN (SELECT oi.course_id, SUM(oi.total) AS revenue
                       FROM order_items oi JOIN orders o ON o.id = oi.order_id AND o.status = 'paid'
                      GROUP BY oi.course_id) rv ON rv.course_id = c.id";

    private const EFFECTIVE_PRICE = 'CASE WHEN c.sale_price IS NOT NULL AND c.sale_price < c.price THEN c.sale_price ELSE c.price END';

    // ------------------------------------------------------------------ queries

    /** GET /api/courses — server-side search, filters, sorting and pagination. */
    public static function list(Request $request): array
    {
        [$where, $params] = self::filters($request);
        $dir = strtolower((string) $request->query('dir', 'desc')) === 'asc' ? 'ASC' : 'DESC';
        $order = match ((string) $request->query('sort', 'updated')) {
            'title' => "c.title {$dir}",
            'code' => "c.code {$dir}",
            'price' => self::EFFECTIVE_PRICE . " {$dir}",
            'students' => "students_count {$dir}",
            'enrollments' => "enrollments_count {$dir}",
            'revenue' => "revenue {$dir}",
            'commission' => "c.commission_rate {$dir}",
            'status' => "FIELD(c.status, 'active', 'draft', 'inactive', 'archived') {$dir}",
            'created' => "c.created_at {$dir}",
            'sort_order' => "c.sort_order {$dir}, c.title ASC",
            default => "c.updated_at {$dir}",
        };

        $from = ' FROM courses c LEFT JOIN course_categories cat ON cat.id = c.category_id
                  LEFT JOIN course_instructors i ON i.id = c.instructor_id WHERE ' . implode(' AND ', $where);
        $total = (int) DB::value('SELECT COUNT(*)' . $from, $params);
        $perPage = (int) $request->query('per_page', '10');
        $perPage = in_array($perPage, self::PAGE_SIZES, true) ? $perPage : 10;
        $pages = max(1, (int) ceil($total / $perPage));
        $page = min(max(1, (int) $request->query('page', '1')), $pages);

        $rows = DB::all(
            self::SELECT . ' WHERE ' . implode(' AND ', $where) . " ORDER BY {$order}, c.title ASC, c.id DESC LIMIT :limit OFFSET :offset",
            $params + ['limit' => $perPage, 'offset' => ($page - 1) * $perPage],
        );

        return [
            'items' => array_map([self::class, 'present'], $rows),
            'pagination' => ['page' => $page, 'perPage' => $perPage, 'total' => $total, 'totalPages' => $pages],
            'stats' => self::stats(),
        ];
    }

    /** @return array{0: list<string>, 1: array<string, mixed>} */
    private static function filters(Request $request): array
    {
        $where = ['1 = 1'];
        $params = [];

        $q = trim((string) $request->query('q', ''));
        if ($q !== '') {
            $like = '%' . addcslashes(mb_substr($q, 0, 80), '%_\\') . '%';
            $where[] = '(c.title LIKE :q1 OR c.code LIKE :q2 OR c.short_title LIKE :q3 OR cat.name LIKE :q4 OR i.name LIKE :q5)';
            foreach (['q1', 'q2', 'q3', 'q4', 'q5'] as $k) {
                $params[$k] = $like;
            }
        }
        $status = (string) $request->query('status', '');
        if (in_array($status, self::STATUSES, true)) {
            $where[] = 'c.status = :status';
            $params['status'] = $status;
        }
        $category = (string) $request->query('category', '');
        if (ctype_digit($category)) {
            $where[] = 'c.category_id = :category';
            $params['category'] = (int) $category;
        } elseif ($category === 'none') {
            $where[] = 'c.category_id IS NULL';
        }
        $instructor = (string) $request->query('instructor', '');
        if (ctype_digit($instructor)) {
            $where[] = 'c.instructor_id = :instructor';
            $params['instructor'] = (int) $instructor;
        }
        $mode = (string) $request->query('delivery_mode', '');
        if (in_array($mode, self::MODES, true)) {
            $where[] = 'c.delivery_mode = :mode';
            $params['mode'] = $mode;
        }
        $level = (string) $request->query('level', '');
        if (in_array($level, self::LEVELS, true)) {
            $where[] = 'c.level = :level';
            $params['level'] = $level;
        }
        $featured = (string) $request->query('featured', '');
        if ($featured === '1' || $featured === '0') {
            $where[] = 'c.featured = :featured';
            $params['featured'] = (int) $featured;
        }
        foreach (['price_min' => '>=', 'price_max' => '<='] as $key => $op) {
            $v = (string) $request->query($key, '');
            if ($v !== '' && is_numeric($v)) {
                $where[] = self::EFFECTIVE_PRICE . " {$op} :{$key}";
                $params[$key] = (float) $v;
            }
        }
        return [$where, $params];
    }

    /** Catalogue-wide counts for the KPI cards (not affected by filters). */
    public static function stats(): array
    {
        $row = DB::first(
            "SELECT COUNT(*) AS total, SUM(status = 'active') AS active, SUM(status = 'draft') AS draft,
                    SUM(status = 'inactive') AS inactive, SUM(status = 'archived') AS archived,
                    SUM(featured = 1) AS featured, AVG(commission_rate) AS commission, MAX(commission_rate) AS max_commission
               FROM courses",
        ) ?? [];
        return [
            'total' => (int) ($row['total'] ?? 0),
            'active' => (int) ($row['active'] ?? 0),
            'draft' => (int) ($row['draft'] ?? 0),
            'inactive' => (int) ($row['inactive'] ?? 0),
            'archived' => (int) ($row['archived'] ?? 0),
            'featured' => (int) ($row['featured'] ?? 0),
            'enrollments' => (int) DB::value('SELECT COUNT(*) FROM enrollments'),
            'revenue' => (float) DB::value("SELECT COALESCE(SUM(oi.total), 0) FROM order_items oi JOIN orders o ON o.id = oi.order_id AND o.status = 'paid'"),
            'averageCommission' => round((float) ($row['commission'] ?? 0), 1),
            'maxCommission' => round((float) ($row['max_commission'] ?? 0), 1),
        ];
    }

    /** GET /api/courses/{id} — the course with its category, trainer, enrollments, sales and activity. */
    public static function show(string $id): array
    {
        $course = self::find($id);
        $cid = (int) $course['id'];

        $enrollments = DB::all(
            "SELECT e.enrollment_code, e.status, e.progress, e.intake, e.enrolled_at, e.completed_at, e.updated_at,
                    s.student_code, s.full_name, s.email, s.status AS student_status, s.city,
                    (SELECT COALESCE(SUM(oi.total), 0) FROM order_items oi JOIN orders o ON o.id = oi.order_id
                      WHERE oi.id = e.order_item_id AND o.status = 'paid') AS amount
               FROM enrollments e JOIN students s ON s.id = e.student_id
              WHERE e.course_id = ? ORDER BY e.enrolled_at DESC, e.id DESC LIMIT 200",
            [$cid],
        );
        $summary = DB::first(
            "SELECT COUNT(*) AS total, SUM(status = 'completed') AS completed, SUM(status IN ('active','pending')) AS active,
                    SUM(status <> 'cancelled') AS live, AVG(CASE WHEN status <> 'cancelled' THEN progress END) AS progress,
                    COUNT(DISTINCT CASE WHEN status <> 'cancelled' THEN student_id END) AS students
               FROM enrollments WHERE course_id = ?",
            [$cid],
        ) ?? [];
        $live = (int) ($summary['live'] ?? 0);
        $completed = (int) ($summary['completed'] ?? 0);

        // Sales come from real orders (the Orders module fills these in later).
        $since = gmdate('Y-m-01', strtotime('-5 months', strtotime(gmdate('Y-m-01'))));
        $byMonth = [];
        foreach (DB::all(
            "SELECT DATE_FORMAT(o.placed_at, '%Y-%m') AS ym, SUM(oi.total) AS revenue, COUNT(DISTINCT o.id) AS orders
               FROM order_items oi JOIN orders o ON o.id = oi.order_id
              WHERE oi.course_id = ? AND o.status = 'paid' AND o.placed_at >= ? GROUP BY ym",
            [$cid, $since],
        ) as $m) {
            $byMonth[$m['ym']] = $m;
        }
        $months = [];
        for ($k = 5; $k >= 0; $k--) {
            $ts = strtotime("-{$k} months", strtotime(gmdate('Y-m-01')));
            $ym = gmdate('Y-m', $ts);
            $months[] = [
                'month' => gmdate('M', $ts),
                'revenue' => (float) ($byMonth[$ym]['revenue'] ?? 0),
                'orders' => (int) ($byMonth[$ym]['orders'] ?? 0),
            ];
        }
        $orders = DB::first(
            "SELECT COUNT(DISTINCT CASE WHEN o.status = 'paid' THEN o.id END) AS paid,
                    COUNT(DISTINCT CASE WHEN o.status = 'refunded' THEN o.id END) AS refunds,
                    COALESCE(SUM(CASE WHEN o.status = 'paid' THEN oi.total END), 0) AS revenue
               FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.course_id = ?",
            [$cid],
        ) ?? [];
        $paid = (int) ($orders['paid'] ?? 0);
        $revenue = (float) ($orders['revenue'] ?? 0);

        $affiliates = DB::all(
            "SELECT u.full_name AS name,
                    (SELECT COUNT(*) FROM referral_clicks rc JOIN affiliate_links l ON l.id = rc.affiliate_link_id
                      WHERE l.affiliate_id = a.id AND l.course_id = :c1) AS clicks,
                    COUNT(DISTINCT oi.order_id) AS conversions, COALESCE(SUM(oi.total), 0) AS revenue,
                    (SELECT COALESCE(SUM(cm.amount), 0) FROM commissions cm JOIN order_items x ON x.order_id = cm.order_id
                      WHERE x.course_id = :c2 AND cm.source_type = 'affiliate' AND cm.beneficiary_user_id = a.user_id
                        AND cm.status NOT IN ('reversed','rejected')) AS commission
               FROM affiliates a JOIN users u ON u.id = a.user_id
               LEFT JOIN orders o ON o.affiliate_id = a.id AND o.status = 'paid'
               LEFT JOIN order_items oi ON oi.order_id = o.id AND oi.course_id = :c3
              WHERE EXISTS (SELECT 1 FROM affiliate_links l WHERE l.affiliate_id = a.id AND l.course_id = :c4)
                 OR oi.id IS NOT NULL
              GROUP BY a.id ORDER BY revenue DESC, name LIMIT 20",
            ['c1' => $cid, 'c2' => $cid, 'c3' => $cid, 'c4' => $cid],
        );

        $logs = DB::all(
            "SELECT l.id, l.action, l.description, l.created_at, a.full_name AS actor
               FROM user_activity_logs l LEFT JOIN users a ON a.id = l.user_id
              WHERE l.target_type = 'course' AND l.target_id = ? ORDER BY l.created_at DESC, l.id DESC LIMIT 30",
            [$cid],
        );
        $activity = array_map(static fn ($l) => [
            'id' => 'log-' . $l['id'],
            'kind' => match ($l['action']) {
                'courses.created', 'courses.duplicated' => 'created',
                'courses.activated' => 'published',
                'courses.archived' => 'archived',
                default => 'updated',
            },
            'text' => $l['description'] . ($l['actor'] ? " · by {$l['actor']}" : ''),
            'at' => AuthService::iso($l['created_at']),
        ], $logs);
        if (!array_filter($logs, static fn ($l) => $l['action'] === 'courses.created' || $l['action'] === 'courses.duplicated')) {
            $activity[] = ['id' => 'created', 'kind' => 'created', 'text' => "Course created as {$course['code']}", 'at' => AuthService::iso($course['created_at'])];
        }
        foreach (array_slice($enrollments, 0, 6) as $e) {
            $activity[] = [
                'id' => 'enr-' . $e['enrollment_code'], 'kind' => 'enrollment',
                'text' => "{$e['full_name']} enrolled ({$e['status']})", 'at' => AuthService::iso($e['enrolled_at']),
            ];
        }
        usort($activity, static fn ($a, $b) => strcmp((string) $b['at'], (string) $a['at']));

        return [
            'course' => self::present($course),
            'stats' => [
                'students' => (int) ($summary['students'] ?? 0),
                'activeEnrollments' => (int) ($summary['active'] ?? 0),
                'completed' => $completed,
                'totalEnrollments' => (int) ($summary['total'] ?? 0),
                'completionRate' => $live ? (int) round($completed / $live * 100) : 0,
                'averageProgress' => (int) round((float) ($summary['progress'] ?? 0)),
                'revenue' => $revenue,
            ],
            'enrollments' => array_map(static fn ($e) => [
                'id' => $e['enrollment_code'],
                'status' => $e['status'],
                'progress' => (int) $e['progress'],
                'intake' => (string) $e['intake'],
                'enrolledAt' => AuthService::iso($e['enrolled_at']),
                'completedAt' => AuthService::iso($e['completed_at']),
                'cancelledAt' => $e['status'] === 'cancelled' ? AuthService::iso($e['updated_at']) : null,
                'amount' => (float) $e['amount'],
                'student' => [
                    'id' => $e['student_code'], 'name' => $e['full_name'], 'email' => (string) $e['email'],
                    'status' => $e['student_status'], 'city' => (string) $e['city'],
                ],
            ], $enrollments),
            'sales' => [
                'months' => $months,
                'orders' => $paid,
                'refunds' => (int) ($orders['refunds'] ?? 0),
                'averageOrder' => $paid ? (int) round($revenue / $paid) : 0,
            ],
            'affiliates' => array_map(static fn ($a) => [
                'name' => $a['name'],
                'clicks' => (int) $a['clicks'],
                'signups' => (int) $a['conversions'],
                'conversions' => (int) $a['conversions'],
                'revenue' => (float) $a['revenue'],
                'commission' => (float) $a['commission'],
            ], $affiliates),
            'activity' => $activity,
        ];
    }

    // ------------------------------------------------------------------ writes

    /** POST /api/courses */
    public static function create(Request $request): array
    {
        $in = self::readInput($request, self::defaults());
        if (!self::isSuperAdmin($request)) {
            $in['commissionRate'] = 10.0;
        }
        $code = $request->input('code');
        $code = is_scalar($code) ? strtoupper(trim((string) $code)) : '';
        $errors = self::validate($in, null);
        if ($code !== '') {
            if (!preg_match('/^[A-Z0-9][A-Z0-9_-]{1,29}$/', $code)) {
                $errors['code'] = 'Use 2–30 letters, numbers, dashes or underscores.';
            } elseif (DB::value('SELECT 1 FROM courses WHERE code = ?', [$code])) {
                $errors['code'] = 'Another course already uses this code.';
            }
        }
        if (!in_array($in['status'], ['draft', 'active'], true)) {
            $errors['status'] = 'New courses start as Draft or Active.';
        } elseif ($in['status'] === 'active') {
            $errors += self::transitionErrors($request, ['status' => 'draft'], 'active', $in);
        }
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }

        $id = DB::transaction(function () use ($in, $code, $request): int {
            $cols = self::columns($in);
            $cols += [
                'uuid' => Str::uuid(),
                'code' => $code !== '' ? $code : 'TMP-' . bin2hex(random_bytes(6)),
                'slug' => self::uniqueSlug($in['title'], null),
                'status' => $in['status'],
                'published_at' => $in['status'] === 'active' ? DB::now() : null,
                'created_by' => $request->userId() ?: null,
                'updated_by' => $request->userId() ?: null,
            ];
            DB::query(
                'INSERT INTO courses (' . implode(', ', array_keys($cols)) . ') VALUES (' . implode(', ', array_fill(0, count($cols), '?')) . ')',
                array_values($cols),
            );
            $id = DB::lastId();
            if ($code === '') {
                $auto = 'CRS-' . (100 + $id);
                if (DB::value('SELECT 1 FROM courses WHERE code = ?', [$auto])) {
                    $auto .= '-' . strtoupper(bin2hex(random_bytes(2)));
                }
                DB::query('UPDATE courses SET code = ? WHERE id = ?', [$auto, $id]);
            }
            $saved = DB::first('SELECT code, title FROM courses WHERE id = ?', [$id]);
            ActivityLogger::log(
                $request, 'courses.created', "Created course {$saved['code']} · {$saved['title']}" . ($in['status'] === 'active' ? ' (active)' : ' (draft)'),
                $id, ['status' => $in['status']], null, 'course',
            );
            return $id;
        });
        return self::present(self::find((string) $id));
    }

    /**
     * PUT /api/courses/{id} — partial update: only the fields sent are changed, so each Courses
     * page can save what it edits without wiping the rest. The id, uuid and code never change.
     */
    public static function update(Request $request, string $id): array
    {
        $course = self::find($id);
        $current = self::toInput($course);
        $in = self::readInput($request, $current);
        if (!self::isSuperAdmin($request)) {
            $in['commissionRate'] = $current['commissionRate'];
        }
        $errors = self::validate($in, $course);
        $code = $request->input('code');
        if ($code !== null && strcasecmp(trim((string) (is_scalar($code) ? $code : '')), (string) $course['code']) !== 0) {
            $errors['code'] = "The course code can't be changed once the course exists.";
        }
        if ($in['status'] !== $course['status']) {
            $errors += self::transitionErrors($request, $course, $in['status'], $in);
        }
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }

        $changed = [];
        foreach (self::FIELDS as $key => $col) {
            if (self::differs($current[$key], $in[$key])) {
                $changed[] = $key;
            }
        }
        $statusChanged = $in['status'] !== $course['status'];
        if (!$changed && !$statusChanged) {
            return self::present($course);
        }

        DB::transaction(function () use ($request, $course, $in, $changed, $statusChanged): void {
            $cid = (int) $course['id'];
            $cols = self::columns($in);
            if (in_array('title', $changed, true)) {
                $cols['slug'] = self::uniqueSlug($in['title'], $cid);
            }
            $cols['updated_by'] = $request->userId() ?: null;
            DB::query(
                'UPDATE courses SET ' . implode(', ', array_map(static fn ($c) => "{$c} = ?", array_keys($cols))) . ' WHERE id = ?',
                [...array_values($cols), $cid],
            );
            if ($changed) {
                ActivityLogger::log(
                    $request, 'courses.updated', "Updated course {$course['code']} · {$in['title']}", $cid,
                    ['fields' => $changed], null, 'course',
                );
            }
            if ($statusChanged) {
                self::applyStatus($request, $course, $in['status']);
            }
        });
        return self::present(self::find($id));
    }

    /** POST /api/courses/{id}/activate|deactivate|archive — one place for status rules and logging. */
    public static function changeStatus(Request $request, string $id, string $status): array
    {
        $course = self::find($id);
        if ($course['status'] === $status) {
            return self::present($course);
        }
        $errors = self::transitionErrors($request, $course, $status, self::toInput($course));
        if ($errors) {
            $message = $errors['status'] ?? 'Complete the course before activating it.';
            throw HttpException::validation($errors, $message);
        }
        DB::transaction(fn () => self::applyStatus($request, $course, $status));
        return self::present(self::find($id));
    }

    /** @return array<string, string> */
    private static function transitionErrors(Request $request, array $course, string $to, array $in): array
    {
        if (!in_array($to, self::STATUSES, true)) {
            return ['status' => 'Choose Draft, Active, Inactive or Archived.'];
        }
        if ($to === 'archived' && !PermissionMiddleware::allows($request, 'courses.archive')) {
            throw HttpException::forbidden("You don't have permission to archive courses.");
        }
        if ($to === 'inactive' && $course['status'] !== 'active') {
            return ['status' => 'Only active courses can be deactivated.'];
        }
        if ($to === 'active') {
            $errors = [];
            if ((float) $in['price'] <= 0) {
                $errors['price'] = 'Set a price before activating the course.';
            }
            // Phase 1.1: readInput() keeps non-scalar values for validate(); never cast an array here (500).
            if (mb_strlen(trim(is_scalar($in['description']) ? (string) $in['description'] : '')) < 40) {
                $errors['description'] = 'Add a description of at least 40 characters before activating the course.';
            }
            if (!$in['categoryId']) {
                $errors['categoryId'] = 'Choose a category before activating the course.';
            }
            return $errors;
        }
        return [];
    }

    private static function applyStatus(Request $request, array $course, string $to): void
    {
        $cid = (int) $course['id'];
        $now = DB::now();
        match ($to) {
            'active' => DB::query('UPDATE courses SET status = ?, archived_at = NULL, published_at = COALESCE(published_at, ?), updated_by = ? WHERE id = ?', [$to, $now, $request->userId() ?: null, $cid]),
            'archived' => DB::query('UPDATE courses SET status = ?, featured = 0, archived_at = ?, updated_by = ? WHERE id = ?', [$to, $now, $request->userId() ?: null, $cid]),
            default => DB::query('UPDATE courses SET status = ?, featured = 0, archived_at = NULL, updated_by = ? WHERE id = ?', [$to, $request->userId() ?: null, $cid]),
        };
        [$action, $verb] = match ($to) {
            'active' => ['courses.activated', 'Activated'],
            'inactive' => ['courses.deactivated', 'Deactivated'],
            'archived' => ['courses.archived', 'Archived'],
            default => ['courses.status_changed', 'Moved to draft:'],
        };
        ActivityLogger::log(
            $request, $action, "{$verb} course {$course['code']} · {$course['title']}", $cid,
            ['from' => $course['status'], 'to' => $to], null, 'course',
        );
    }

    /** POST /api/courses/{id}/duplicate — copies the catalogue details into a new draft. */
    public static function duplicate(Request $request, string $id): array
    {
        $source = self::find($id);
        $in = self::toInput($source);
        $title = mb_substr($source['title'], 0, 190) . ' (Copy)';
        for ($n = 2; DB::value('SELECT 1 FROM courses WHERE title = ?', [$title]); $n++) {
            $title = mb_substr($source['title'], 0, 186) . " (Copy {$n})";
        }
        $in['title'] = $title;
        $in['featured'] = false;
        $image = null;
        if ($source['image_path']) {
            $from = PhotoStorage::path(basename((string) $source['image_path']), 'courses');
            if ($from) {
                $image = 'courses/' . bin2hex(random_bytes(16)) . '.' . pathinfo($from, PATHINFO_EXTENSION);
                if (!@copy($from, dirname($from) . '/' . basename($image))) {
                    $image = null;
                }
            }
        }
        $newId = DB::transaction(function () use ($request, $in, $source, $image): int {
            $cols = self::columns($in) + [
                'uuid' => Str::uuid(), 'code' => 'TMP-' . bin2hex(random_bytes(6)),
                'slug' => self::uniqueSlug($in['title'], null), 'status' => 'draft', 'image_path' => $image,
                'created_by' => $request->userId() ?: null, 'updated_by' => $request->userId() ?: null,
            ];
            DB::query(
                'INSERT INTO courses (' . implode(', ', array_keys($cols)) . ') VALUES (' . implode(', ', array_fill(0, count($cols), '?')) . ')',
                array_values($cols),
            );
            $newId = DB::lastId();
            $code = 'CRS-' . (100 + $newId);
            if (DB::value('SELECT 1 FROM courses WHERE code = ?', [$code])) {
                $code .= '-' . strtoupper(bin2hex(random_bytes(2)));
            }
            DB::query('UPDATE courses SET code = ? WHERE id = ?', [$code, $newId]);
            ActivityLogger::log(
                $request, 'courses.duplicated', "Created {$code} · {$in['title']} as a copy of {$source['code']}", $newId,
                ['source' => (int) $source['id']], null, 'course',
            );
            return $newId;
        });
        return self::present(self::find((string) $newId));
    }

    /**
     * DELETE /api/courses/{id} — only for courses nothing refers to (no enrollments, orders,
     * certificates, affiliate links, commission rules or leads). Everything else is archived.
     */
    public static function delete(Request $request, string $id): array
    {
        $course = self::find($id);
        $cid = (int) $course['id'];
        $refs = (int) DB::value(
            'SELECT (SELECT COUNT(*) FROM enrollments WHERE course_id = :a) + (SELECT COUNT(*) FROM order_items WHERE course_id = :b)
                  + (SELECT COUNT(*) FROM affiliate_links WHERE course_id = :c) + (SELECT COUNT(*) FROM commission_rules WHERE course_id = :d)
                  + (SELECT COUNT(*) FROM sales_leads WHERE course_id = :e)',
            ['a' => $cid, 'b' => $cid, 'c' => $cid, 'd' => $cid, 'e' => $cid],
        );
        if ($refs > 0) {
            throw new HttpException(
                409,
                "{$course['title']} has enrollments, orders or other records linked to it, so it can't be deleted. Archive it instead — history is kept.",
                null,
                'course_in_use',
            );
        }
        DB::transaction(function () use ($request, $course, $cid): void {
            DB::query('DELETE FROM courses WHERE id = ?', [$cid]);
            ActivityLogger::log($request, 'courses.deleted', "Deleted course {$course['code']} · {$course['title']}", $cid, null, null, 'course');
        });
        PhotoStorage::delete($course['image_path']);
        return ['id' => $cid, 'deleted' => true];
    }

    /** POST /api/courses/{id}/image {image: data URL} — validated by contents, stored on disk, path in MySQL. */
    public static function uploadImage(Request $request, string $id): array
    {
        $course = self::find($id);
        $data = $request->input('image');
        if (!is_string($data) || $data === '') {
            throw HttpException::validation(['image' => 'Choose an image to upload.'], 'Validation failed.');
        }
        $stored = PhotoStorage::storeDataUrl($data, 'image', 'courses');
        try {
            DB::transaction(function () use ($request, $course, $stored): void {
                DB::query('UPDATE courses SET image_path = ?, updated_by = ? WHERE id = ?', [$stored, $request->userId() ?: null, (int) $course['id']]);
                ActivityLogger::log(
                    $request, 'courses.image_updated', "Updated the image of {$course['code']} · {$course['title']}",
                    (int) $course['id'], null, null, 'course',
                );
            });
        } catch (\Throwable $e) {
            PhotoStorage::delete($stored);
            throw $e;
        }
        PhotoStorage::delete($course['image_path']);
        return self::present(self::find($id));
    }

    /** DELETE /api/courses/{id}/image */
    public static function removeImage(Request $request, string $id): array
    {
        $course = self::find($id);
        if ($course['image_path']) {
            DB::query('UPDATE courses SET image_path = NULL, updated_by = ? WHERE id = ?', [$request->userId() ?: null, (int) $course['id']]);
            ActivityLogger::log(
                $request, 'courses.image_updated', "Removed the image of {$course['code']} · {$course['title']}",
                (int) $course['id'], null, null, 'course',
            );
            PhotoStorage::delete($course['image_path']);
        }
        return self::present(self::find($id));
    }

    // ------------------------------------------------------------------ input + validation

    /** @return array<string, mixed> */
    private static function defaults(): array
    {
        return [
            'title' => '', 'shortTitle' => '', 'shortDescription' => '', 'description' => '',
            'learningOutcomes' => [], 'modules' => [], 'categoryId' => null, 'instructorId' => null,
            'level' => 'beginner', 'deliveryMode' => 'online', 'language' => 'English',
            'durationValue' => null, 'durationUnit' => 'weeks', 'durationHours' => null, 'awardingBody' => '',
            'certificate' => true, 'intakes' => [], 'price' => null, 'salePrice' => null, 'currency' => 'PKR',
            'installments' => false, 'commissionRate' => 10.0, 'loyaltyPoints' => null, 'featured' => false,
            'coverTone' => 'blue', 'sortOrder' => 0, 'status' => 'draft',
        ];
    }

    /** The stored course as API input values (used as the base for partial updates). */
    private static function toInput(array $c): array
    {
        return [
            'title' => $c['title'], 'shortTitle' => (string) $c['short_title'],
            'shortDescription' => (string) $c['short_description'], 'description' => (string) $c['description'],
            'learningOutcomes' => self::jsonList($c['learning_outcomes']), 'modules' => self::jsonList($c['modules']),
            'categoryId' => $c['category_id'] === null ? null : (int) $c['category_id'],
            'instructorId' => $c['instructor_id'] === null ? null : (int) $c['instructor_id'],
            'level' => $c['level'], 'deliveryMode' => $c['delivery_mode'], 'language' => $c['language'],
            'durationValue' => $c['duration_value'] === null ? null : (int) $c['duration_value'],
            'durationUnit' => $c['duration_unit'],
            'durationHours' => $c['duration_hours'] === null ? null : (int) $c['duration_hours'],
            'awardingBody' => (string) $c['awarding_body'], 'certificate' => (bool) $c['certificate'],
            'intakes' => self::jsonList($c['intakes']), 'price' => (float) $c['price'],
            'salePrice' => $c['sale_price'] === null ? null : (float) $c['sale_price'], 'currency' => $c['currency'],
            'installments' => (bool) $c['installments'], 'commissionRate' => (float) $c['commission_rate'],
            'loyaltyPoints' => $c['loyalty_points'] === null ? null : (int) $c['loyalty_points'],
            'featured' => (bool) $c['featured'], 'coverTone' => $c['cover_tone'], 'sortOrder' => (int) $c['sort_order'],
            'status' => $c['status'],
        ];
    }

    /** Request values over a base; strings trimmed, numbers parsed (unparseable values fail validation). */
    private static function readInput(Request $request, array $base): array
    {
        $body = $request->input();
        $in = $base;
        foreach (array_keys(self::defaults()) as $key) {
            if (!array_key_exists($key, $body)) {
                continue;
            }
            $v = $body[$key];
            $in[$key] = match ($key) {
                'learningOutcomes', 'modules', 'intakes' => $v,
                'certificate', 'installments', 'featured' => $v === true || $v === 1 || $v === '1' || $v === 'true',
                'categoryId', 'instructorId' => ($v === null || $v === '') ? null : $v,
                'price', 'salePrice', 'durationValue', 'durationHours', 'commissionRate', 'loyaltyPoints', 'sortOrder' => ($v === null || $v === '') ? null : $v,
                default => is_scalar($v) ? trim((string) $v) : $v,
            };
        }
        return $in;
    }

    /**
     * Validates (and normalises in place) a full set of input values.
     * @return array<string, string> field => message
     */
    private static function validate(array &$in, ?array $course): array
    {
        $e = [];
        $str = static fn ($v) => is_string($v) ? $v : null;

        $title = $str($in['title']);
        if ($title === null || $title === '') {
            $e['title'] = 'Course title is required.';
        } elseif (mb_strlen($title) < 3 || mb_strlen($title) > 200) {
            $e['title'] = 'Use 3–200 characters for the title.';
        } elseif (DB::value('SELECT 1 FROM courses WHERE title = ? AND id <> ?', [$title, (int) ($course['id'] ?? 0)])) {
            $e['title'] = 'Another course already uses this title.';
        }
        foreach (['shortTitle' => 60, 'shortDescription' => 255, 'description' => 10000, 'language' => 60, 'awardingBody' => 120] as $key => $max) {
            $v = $str($in[$key]);
            if ($v === null) {
                $e[$key] = 'Enter text.';
            } elseif (mb_strlen($v) > $max) {
                $e[$key] = "Keep this under {$max} characters.";
            }
        }
        if (!isset($e['shortTitle']) && $in['shortTitle'] === '' && !isset($e['title'])) {
            $in['shortTitle'] = mb_substr(implode(' ', array_slice(preg_split('/\s+/', (string) $title) ?: [], 0, 3)), 0, 60);
        }
        if (!isset($e['language']) && $in['language'] === '') {
            $e['language'] = 'Language is required.';
        }

        foreach (['categoryId' => ['course_categories', 'Choose a category.'], 'instructorId' => ['course_instructors', 'Choose an instructor from the list.']] as $key => [$table, $msg]) {
            $v = $in[$key];
            if ($v === null) {
                if ($key === 'categoryId') {
                    $e[$key] = $msg;
                }
                continue;
            }
            if (!(is_int($v) || (is_string($v) && ctype_digit($v))) || !DB::value("SELECT 1 FROM {$table} WHERE id = ?", [(int) $v])) {
                $e[$key] = $msg;
            } else {
                $in[$key] = (int) $v;
            }
        }

        foreach (['level' => self::LEVELS, 'deliveryMode' => self::MODES, 'durationUnit' => self::UNITS, 'coverTone' => self::TONES] as $key => $allowed) {
            if (!in_array($in[$key], $allowed, true)) {
                $e[$key] = 'Choose one of the listed options.';
            }
        }
        if (!in_array($in['status'], self::STATUSES, true)) {
            $e['status'] = 'Choose Draft, Active, Inactive or Archived.';
        }
        $in['currency'] = is_string($in['currency']) ? strtoupper($in['currency']) : $in['currency'];
        if (!in_array($in['currency'], self::CURRENCIES, true)) {
            $e['currency'] = 'Choose a supported currency.';
        }

        $int = static function ($v, int $min, int $max): ?int {
            if (is_int($v) || (is_float($v) && floor($v) === $v) || (is_string($v) && preg_match('/^\d+$/', $v))) {
                $n = (int) $v;
                return $n >= $min && $n <= $max ? $n : null;
            }
            return null;
        };
        $dv = $int($in['durationValue'], 1, 1000);
        if ($in['durationValue'] === null || $dv === null) {
            $e['durationValue'] = 'Enter a duration between 1 and 1,000.';
        } else {
            $in['durationValue'] = $dv;
        }
        foreach (['durationHours' => [5000, 'Enter 0–5,000 hours.'], 'loyaltyPoints' => [1000000, 'Enter 0–1,000,000 points.'], 'sortOrder' => [100000, 'Enter a position from 0 to 100,000.']] as $key => [$max, $msg]) {
            if ($in[$key] === null) {
                $in[$key] = $key === 'sortOrder' ? 0 : null;
                continue;
            }
            $n = $int($in[$key], 0, $max);
            if ($n === null) {
                $e[$key] = $msg;
            } else {
                $in[$key] = $n;
            }
        }

        $money = static fn ($v) => (is_int($v) || is_float($v) || (is_string($v) && is_numeric($v))) ? round((float) $v, 2) : null;
        $price = $money($in['price']);
        if ($in['price'] === null || $price === null) {
            $e['price'] = 'Enter a price.';
        } elseif ($price < 0 || $price > self::MAX_PRICE) {
            $e['price'] = 'Enter a price of 0 or more.';
        } else {
            $in['price'] = $price;
        }
        if ($in['salePrice'] !== null) {
            $sale = $money($in['salePrice']);
            if ($sale === null || $sale <= 0) {
                $e['salePrice'] = 'Enter a sale price above 0, or leave it empty.';
            } elseif (!isset($e['price']) && $sale >= $price) {
                $e['salePrice'] = 'The sale price must be lower than the regular price.';
            } else {
                $in['salePrice'] = $sale;
            }
        }
        $rate = $money($in['commissionRate']);
        if ($rate === null || $rate < 0 || $rate > 100) {
            $e['commissionRate'] = 'Enter a commission rate from 0 to 100%.';
        } else {
            $in['commissionRate'] = $rate;
        }

        // Lists: learning outcomes, syllabus modules, open intakes.
        if (!is_array($in['learningOutcomes']) || !array_is_list($in['learningOutcomes']) || count($in['learningOutcomes']) > 20) {
            $e['learningOutcomes'] = 'Add up to 20 learning outcomes.';
        } else {
            $out = [];
            foreach ($in['learningOutcomes'] as $o) {
                if (!is_string($o) || mb_strlen(trim($o)) > 300) {
                    $e['learningOutcomes'] = 'Keep each learning outcome under 300 characters.';
                    break;
                }
                if (trim($o) !== '') {
                    $out[] = trim($o);
                }
            }
            $in['learningOutcomes'] = $out;
        }
        if (!is_array($in['modules']) || !array_is_list($in['modules']) || count($in['modules']) > 50) {
            $e['modules'] = 'Add up to 50 modules.';
        } else {
            $mods = [];
            foreach ($in['modules'] as $m) {
                $mt = is_array($m) && is_string($m['title'] ?? null) ? trim($m['title']) : '';
                $hours = is_array($m) ? $int($m['durationHours'] ?? 0, 0, 1000) : null;
                $topics = is_array($m) ? $int($m['topicsCount'] ?? 0, 0, 1000) : null;
                if ($mt === '' || mb_strlen($mt) > 150 || $hours === null || $topics === null) {
                    $e['modules'] = 'Each module needs a title (up to 150 characters), hours and topics from 0 to 1,000.';
                    break;
                }
                $mods[] = ['title' => $mt, 'durationHours' => $hours, 'topicsCount' => $topics];
            }
            $in['modules'] = $mods;
        }
        if (!is_array($in['intakes']) || !array_is_list($in['intakes'])) {
            $e['intakes'] = 'Choose intakes from the list.';
        } else {
            $intakes = array_values(array_unique(array_filter($in['intakes'], 'is_string')));
            if (count($intakes) !== count($in['intakes']) || array_diff($intakes, array_keys(Intakes::ALL))) {
                $e['intakes'] = 'Choose intakes from the list.';
            }
            sort($intakes);
            $in['intakes'] = $intakes;
        }

        // Featured is a catalogue highlight, so it only applies to active courses.
        if ($in['status'] !== 'active') {
            $in['featured'] = false;
        }
        return $e;
    }

    /** Validated input → column values. */
    private static function columns(array $in): array
    {
        $cols = [];
        foreach (self::FIELDS as $key => $col) {
            $v = $in[$key];
            $cols[$col] = match ($key) {
                'learningOutcomes', 'modules', 'intakes' => json_encode($v, JSON_UNESCAPED_UNICODE),
                'certificate', 'installments', 'featured' => $v ? 1 : 0,
                'shortTitle', 'shortDescription', 'description', 'awardingBody' => $v === '' ? null : $v,
                default => $v,
            };
        }
        return $cols;
    }

    private static function differs(mixed $a, mixed $b): bool
    {
        if (is_array($a) || is_array($b)) {
            return json_encode($a) !== json_encode($b);
        }
        if (is_numeric($a) && is_numeric($b)) {
            return (float) $a !== (float) $b;
        }
        return $a !== $b;
    }

    private static function uniqueSlug(string $title, ?int $exceptId): string
    {
        $base = trim((string) preg_replace('/[^a-z0-9]+/', '-', strtolower($title)), '-');
        $base = substr($base !== '' ? $base : 'course', 0, 180);
        $slug = $base;
        for ($n = 2; DB::value('SELECT 1 FROM courses WHERE slug = ? AND id <> ?', [$slug, $exceptId ?? 0]); $n++) {
            $slug = "{$base}-{$n}";
        }
        return $slug;
    }

    private static function isSuperAdmin(Request $request): bool
    {
        return ($request->user['role_slug'] ?? null) === 'super_admin';
    }

    /** @return list<mixed> */
    private static function jsonList(?string $json): array
    {
        $v = $json ? json_decode($json, true) : null;
        return is_array($v) && array_is_list($v) ? $v : [];
    }

    // ------------------------------------------------------------------ lookup + presentation

    public static function find(string $id): array
    {
        if (!ctype_digit($id)) {
            throw HttpException::notFound('Course not found.');
        }
        $row = DB::first(self::SELECT . ' WHERE c.id = ?', [(int) $id]);
        if (!$row) {
            throw HttpException::notFound('Course not found.');
        }
        return $row;
    }

    public static function imageUrl(?string $stored): ?string
    {
        return $stored && preg_match('#^courses/([a-f0-9]{32}\.(?:jpg|png|webp))$#', $stored, $m)
            ? '/api/files/courses/' . $m[1]
            : null;
    }

    public static function present(array $c): array
    {
        $price = (float) $c['price'];
        $sale = $c['sale_price'] === null ? null : (float) $c['sale_price'];
        return [
            'id' => (int) $c['id'],
            'uuid' => $c['uuid'],
            'code' => $c['code'],
            'slug' => $c['slug'],
            'title' => $c['title'],
            'shortTitle' => $c['short_title'] ?: $c['title'],
            'shortDescription' => (string) $c['short_description'],
            'description' => (string) $c['description'],
            'learningOutcomes' => self::jsonList($c['learning_outcomes']),
            'modules' => self::jsonList($c['modules']),
            'categoryId' => $c['category_id'] === null ? null : (int) $c['category_id'],
            'category' => $c['category_id'] === null ? null : [
                'id' => (int) $c['category_id'], 'name' => $c['category_name'], 'color' => $c['category_color'],
            ],
            'instructorId' => $c['instructor_id'] === null ? null : (int) $c['instructor_id'],
            'instructor' => $c['instructor_id'] === null ? null : [
                'id' => (int) $c['instructor_id'], 'name' => $c['instructor_name'], 'title' => (string) $c['instructor_title'],
                'bio' => (string) $c['instructor_bio'], 'email' => (string) $c['instructor_email'],
            ],
            'level' => $c['level'],
            'deliveryMode' => $c['delivery_mode'],
            'language' => $c['language'],
            'durationValue' => $c['duration_value'] === null ? null : (int) $c['duration_value'],
            'durationUnit' => $c['duration_unit'],
            'durationHours' => $c['duration_hours'] === null ? null : (int) $c['duration_hours'],
            'awardingBody' => (string) $c['awarding_body'],
            'certificate' => (bool) $c['certificate'],
            'intakes' => self::jsonList($c['intakes']),
            'price' => $price,
            'salePrice' => $sale,
            'effectivePrice' => $sale !== null && $sale < $price ? $sale : $price,
            'currency' => $c['currency'],
            'installments' => (bool) $c['installments'],
            'commissionRate' => (float) $c['commission_rate'],
            'loyaltyPoints' => $c['loyalty_points'] === null ? null : (int) $c['loyalty_points'],
            'status' => $c['status'],
            'featured' => (bool) $c['featured'],
            'coverTone' => $c['cover_tone'],
            'imageUrl' => self::imageUrl($c['image_path']),
            'sortOrder' => (int) $c['sort_order'],
            'enrollmentsCount' => (int) ($c['enrollments_count'] ?? 0),
            'studentsCount' => (int) ($c['students_count'] ?? 0),
            'revenue' => (float) ($c['revenue'] ?? 0),
            'publishedAt' => AuthService::iso($c['published_at']),
            'archivedAt' => AuthService::iso($c['archived_at']),
            'createdAt' => AuthService::iso($c['created_at']),
            'updatedAt' => AuthService::iso($c['updated_at']),
        ];
    }
}
