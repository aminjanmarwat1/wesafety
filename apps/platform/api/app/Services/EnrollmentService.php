<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Dates;
use App\Helpers\Intakes;
use App\Helpers\Str;
use App\Middleware\PermissionMiddleware;

/**
 * Enrollments: the link between a student and a course (`enrollments`). This service is the
 * only place enrollments are created or changed — the Student module's "Enroll" action, the
 * student form and the CSV import all come through `enroll()`. It coordinates Student +
 * Course + Enrollment only; orders, payments and certificates are referenced, never managed.
 *
 * Public id: the enrollment number (enrollment_code, e.g. ENR-000123).
 * Lifecycle: pending → active → completed; active ⇄ suspended; pending/active/suspended →
 * cancelled; cancelled → active (reactivation, checked like a new enrollment).
 */
final class EnrollmentService
{
    public const STATUSES = ['pending', 'active', 'suspended', 'completed', 'cancelled'];
    public const SOURCES = [
        'direct' => 'Direct', 'admin' => 'Admin', 'referral' => 'Referral', 'affiliate' => 'Affiliate',
        'sales' => 'Sales Agent', 'import' => 'Import', 'order' => 'Online order',
    ];
    /** A student can have at most one of these per course. */
    public const CURRENT = ['pending', 'active', 'suspended'];
    private const TRANSITIONS = [
        'pending' => ['active', 'cancelled'],
        'active' => ['completed', 'suspended', 'cancelled'],
        'suspended' => ['active', 'cancelled'],
        'completed' => [],
        'cancelled' => ['active'],
    ];
    /** Statuses whose progress can still change. */
    private const PROGRESSING = ['active', 'suspended'];
    private const PAGE_SIZES = [10, 20, 25, 50, 100];

    /** Planned finish when none is stored: start (or enrollment) + the course duration. */
    private const ESTIMATED_END = "CASE c.duration_unit
            WHEN 'hours' THEN DATE_ADD(COALESCE(e.starts_at, e.enrolled_at), INTERVAL CEIL(c.duration_value / 8) DAY)
            WHEN 'days' THEN DATE_ADD(COALESCE(e.starts_at, e.enrolled_at), INTERVAL c.duration_value DAY)
            WHEN 'weeks' THEN DATE_ADD(COALESCE(e.starts_at, e.enrolled_at), INTERVAL c.duration_value WEEK)
            WHEN 'months' THEN DATE_ADD(COALESCE(e.starts_at, e.enrolled_at), INTERVAL c.duration_value MONTH)
        END";

    private const FROM = " FROM enrollments e
          JOIN students s ON s.id = e.student_id
          JOIN courses c ON c.id = e.course_id
          LEFT JOIN course_categories cat ON cat.id = c.category_id
          LEFT JOIN course_instructors i ON i.id = e.instructor_id
          LEFT JOIN order_items oi ON oi.id = e.order_item_id
          LEFT JOIN orders o ON o.id = oi.order_id";

    private const COLUMNS = "SELECT e.*, s.student_code, s.full_name AS student_name, s.email AS student_email,
               s.phone AS student_phone, s.city AS student_city, s.status AS student_status,
               c.code AS course_code, c.title AS course_title, c.short_title AS course_short_title,
               c.status AS course_status, c.duration_value, c.duration_unit, c.duration_hours, c.delivery_mode,
               c.certificate AS course_certificate, c.modules AS course_modules, cat.id AS category_id, cat.name AS category_name,
               i.name AS instructor_name, i.title AS instructor_title,
               o.order_number, o.status AS order_status, o.placed_at AS order_placed_at, o.total AS order_total,
               (SELECT p.status FROM payments p WHERE p.order_id = o.id ORDER BY p.id DESC LIMIT 1) AS payment_status,
               (SELECT p.paid_at FROM payments p WHERE p.order_id = o.id AND p.status = 'paid' ORDER BY p.id DESC LIMIT 1) AS paid_at,
               " . self::ESTIMATED_END . " AS estimated_end";

    // ------------------------------------------------------------------ queries

    /** GET /api/enrollments — server-side search, filters, sorting and pagination. */
    public static function list(Request $request): array
    {
        [$where, $params] = self::filters($request);
        $dir = strtolower((string) $request->query('dir', 'desc')) === 'asc' ? 'ASC' : 'DESC';
        $order = match ((string) $request->query('sort', 'enrolled')) {
            'student' => "s.full_name {$dir}",
            'course' => "c.title {$dir}",
            'progress' => "e.progress {$dir}",
            'completed' => "e.completed_at IS NULL, e.completed_at {$dir}",
            'started' => "COALESCE(e.starts_at, e.enrolled_at) {$dir}",
            'expected' => 'COALESCE(e.expected_end_at, ' . self::ESTIMATED_END . ') IS NULL, COALESCE(e.expected_end_at, ' . self::ESTIMATED_END . ") {$dir}",
            'status' => "FIELD(e.status, 'pending', 'active', 'suspended', 'completed', 'cancelled') {$dir}",
            'code' => "e.id {$dir}",
            default => "e.enrolled_at {$dir}",
        };
        $sqlWhere = ' WHERE ' . implode(' AND ', $where);
        $total = (int) DB::value('SELECT COUNT(*)' . self::FROM . $sqlWhere, $params);
        $perPage = (int) $request->query('per_page', '10');
        $perPage = in_array($perPage, self::PAGE_SIZES, true) ? $perPage : 10;
        $pages = max(1, (int) ceil($total / $perPage));
        $page = min(max(1, (int) $request->query('page', '1')), $pages);

        $rows = DB::all(
            self::COLUMNS . self::FROM . $sqlWhere . " ORDER BY {$order}, e.id DESC LIMIT :limit OFFSET :offset",
            $params + ['limit' => $perPage, 'offset' => ($page - 1) * $perPage],
        );
        return [
            'items' => array_map([self::class, 'present'], $rows),
            'pagination' => ['page' => $page, 'perPage' => $perPage, 'total' => $total, 'totalPages' => $pages],
            // Catalogue-wide figures are staff information.
            'stats' => SalesService::isAgent($request) ? null : self::stats(),
        ];
    }

    /** @return array{0: list<string>, 1: array<string, mixed>} */
    private static function filters(Request $request): array
    {
        $where = ['1 = 1'];
        $params = [];
        // A sales agent (enrollments.view) only sees seats on orders they sold.
        if (SalesService::isAgent($request)) {
            $where[] = 'EXISTS (SELECT 1 FROM order_items xi JOIN sales_orders xs ON xs.order_id = xi.order_id WHERE xi.id = e.order_item_id AND xs.sales_agent_id = :own_agent)';
            $params['own_agent'] = $request->userId();
        }
        $q = trim((string) $request->query('q', ''));
        if ($q !== '') {
            $like = '%' . addcslashes(mb_substr($q, 0, 80), '%_\\') . '%';
            $where[] = '(s.full_name LIKE :q1 OR s.email LIKE :q2 OR s.student_code LIKE :q3 OR c.title LIKE :q4
                         OR c.code LIKE :q5 OR c.short_title LIKE :q6 OR e.enrollment_code LIKE :q7)';
            foreach (['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7'] as $k) {
                $params[$k] = $like;
            }
        }
        $student = trim((string) $request->query('student', ''));
        if ($student !== '') {
            $where[] = 's.student_code = :student';
            $params['student'] = $student;
        }
        $course = trim((string) $request->query('course', ''));
        if ($course !== '' && $course !== 'all') {
            $where[] = ctype_digit($course) ? 'c.id = :course' : 'c.code = :course';
            $params['course'] = ctype_digit($course) ? (int) $course : $course;
        }
        $status = (string) $request->query('status', '');
        if (in_array($status, self::STATUSES, true)) {
            $where[] = 'e.status = :status';
            $params['status'] = $status;
        } elseif ($status === 'current') {
            $where[] = "e.status IN ('pending', 'active', 'suspended')";
        }
        $intake = (string) $request->query('intake', '');
        if (Intakes::valid($intake)) {
            $where[] = 'e.intake = :intake';
            $params['intake'] = $intake;
        }
        $source = (string) $request->query('source', '');
        if (isset(self::SOURCES[$source])) {
            $where[] = 'e.source = :source';
            $params['source'] = $source;
        }
        foreach (['instructor' => 'e.instructor_id', 'category' => 'c.category_id'] as $key => $col) {
            $v = (string) $request->query($key, '');
            if (ctype_digit($v)) {
                $where[] = "{$col} = :{$key}";
                $params[$key] = (int) $v;
            }
        }
        $completion = (string) $request->query('completion', '');
        if ($completion === 'completed') {
            $where[] = 'e.completed_at IS NOT NULL';
        } elseif ($completion === 'not_completed') {
            $where[] = 'e.completed_at IS NULL';
        }
        foreach (['enrolled_from' => '>=', 'enrolled_to' => '<='] as $key => $op) {
            $v = (string) $request->query($key, '');
            if (self::validDate($v)) {
                $where[] = "e.enrolled_at {$op} :{$key}";
                $params[$key] = $v . ($op === '>=' ? ' 00:00:00' : ' 23:59:59');
            }
        }
        foreach (['progress_min' => '>=', 'progress_max' => '<='] as $key => $op) {
            $v = (string) $request->query($key, '');
            if (ctype_digit($v) && (int) $v <= 100) {
                $where[] = "e.progress {$op} :{$key}";
                $params[$key] = (int) $v;
            }
        }
        return [$where, $params];
    }

    /** Catalogue-wide figures for the KPI cards (not affected by filters). */
    public static function stats(): array
    {
        $row = DB::first(
            "SELECT COUNT(*) AS total, SUM(e.status = 'pending') AS pending, SUM(e.status = 'active') AS active,
                    SUM(e.status = 'suspended') AS suspended, SUM(e.status = 'completed') AS completed,
                    SUM(e.status = 'cancelled') AS cancelled,
                    AVG(CASE WHEN e.status = 'active' THEN e.progress END) AS avg_progress,
                    SUM(e.status = 'active' AND e.progress >= 85) AS near_completion,
                    SUM(e.status = 'active' AND COALESCE(e.expected_end_at, " . self::ESTIMATED_END . ") BETWEEN UTC_TIMESTAMP() AND DATE_ADD(UTC_TIMESTAMP(), INTERVAL 30 DAY)) AS ending_soon,
                    AVG(CASE WHEN e.status = 'completed' THEN DATEDIFF(e.completed_at, COALESCE(e.starts_at, e.enrolled_at)) END) AS avg_days,
                    SUM(e.status = 'completed' AND e.certificate_code IS NOT NULL) AS certified
               FROM enrollments e JOIN courses c ON c.id = e.course_id",
        ) ?? [];
        $total = (int) ($row['total'] ?? 0);
        return [
            'total' => $total,
            'pending' => (int) ($row['pending'] ?? 0),
            'active' => (int) ($row['active'] ?? 0),
            'suspended' => (int) ($row['suspended'] ?? 0),
            'completed' => (int) ($row['completed'] ?? 0),
            'cancelled' => (int) ($row['cancelled'] ?? 0),
            'averageProgress' => (int) round((float) ($row['avg_progress'] ?? 0)),
            'nearCompletion' => (int) ($row['near_completion'] ?? 0),
            'endingSoon' => (int) ($row['ending_soon'] ?? 0),
            'averageCompletionDays' => $row['avg_days'] === null ? null : (int) round((float) $row['avg_days']),
            'withCertificate' => (int) ($row['certified'] ?? 0),
            'cancellationRate' => $total ? round(((int) $row['cancelled']) / $total * 100, 1) : 0.0,
        ];
    }

    /** GET /api/enrollments/options — what the create/edit forms and filters offer. */
    public static function options(): array
    {
        return [
            // Only active courses take new enrollments; the filter list includes every course.
            'courses' => array_map(static fn ($c) => [
                'id' => (int) $c['id'],
                'code' => $c['code'],
                'title' => $c['title'],
                'shortTitle' => $c['short_title'] ?: $c['title'],
                'status' => $c['status'],
                'price' => (float) $c['price'],
                'effectivePrice' => $c['sale_price'] !== null && (float) $c['sale_price'] < (float) $c['price'] ? (float) $c['sale_price'] : (float) $c['price'],
                'instructorId' => $c['instructor_id'] === null ? null : (int) $c['instructor_id'],
                'intakes' => json_decode((string) ($c['intakes'] ?? '[]'), true) ?: [],
            ], DB::all('SELECT id, code, title, short_title, status, price, sale_price, instructor_id, intakes FROM courses ORDER BY title')),
            'instructors' => array_map(static fn ($i) => [
                'id' => (int) $i['id'], 'name' => $i['name'], 'title' => (string) $i['title'], 'status' => $i['status'],
            ], DB::all('SELECT id, name, title, status FROM course_instructors ORDER BY name')),
            'categories' => array_map(static fn ($c) => ['id' => (int) $c['id'], 'name' => $c['name']],
                DB::all('SELECT id, name FROM course_categories ORDER BY sort_order, name')),
            'intakes' => array_map(static fn ($id, $label) => ['id' => $id, 'label' => $label], array_keys(Intakes::ALL), Intakes::ALL),
            'sources' => array_map(static fn ($id, $label) => ['id' => $id, 'label' => $label], array_keys(self::SOURCES), self::SOURCES),
            'statuses' => self::STATUSES,
        ];
    }

    /** GET /api/enrollments/student-options?q= — student search for the "Select student" picker. */
    public static function studentOptions(Request $request): array
    {
        $q = trim((string) $request->query('q', ''));
        $params = [];
        $where = 's.deleted_at IS NULL';
        if ($q !== '') {
            $like = '%' . addcslashes(mb_substr($q, 0, 80), '%_\\') . '%';
            $where .= ' AND (s.full_name LIKE :q1 OR s.email LIKE :q2 OR s.student_code LIKE :q3)';
            $params = ['q1' => $like, 'q2' => $like, 'q3' => $like];
        }
        $rows = DB::all(
            "SELECT s.id, s.student_code, s.full_name, s.email, s.status,
                    (SELECT GROUP_CONCAT(e.course_id) FROM enrollments e
                      WHERE e.student_id = s.id AND e.status IN ('pending', 'active', 'suspended')) AS current_courses
               FROM students s WHERE {$where} ORDER BY s.full_name LIMIT 20",
            $params,
        );
        return array_map(static fn ($s) => [
            'id' => $s['student_code'],
            'name' => $s['full_name'],
            'email' => (string) $s['email'],
            'status' => $s['status'],
            'currentCourseIds' => array_map('intval', array_filter(explode(',', (string) $s['current_courses']))),
        ], $rows);
    }

    /** GET /api/enrollments/{id} — the enrollment with its student, course, order reference and history. */
    public static function show(string $code): array
    {
        $e = self::find($code);
        $eid = (int) $e['id'];
        $logs = DB::all(
            "SELECT l.id, l.action, l.description, l.metadata, l.created_at, a.full_name AS actor
               FROM user_activity_logs l LEFT JOIN users a ON a.id = l.user_id
              WHERE l.target_type = 'enrollment' AND l.target_id = ?
              ORDER BY l.created_at DESC, l.id DESC LIMIT 50",
            [$eid],
        );

        $timeline = [['id' => 'enrolled', 'kind' => 'enrolled', 'at' => AuthService::iso($e['enrolled_at']),
            'text' => "Enrolled in {$e['course_title']}" . ($e['intake'] ? ' (' . Intakes::label($e['intake']) . ' intake)' : '')]];
        if ($e['paid_at']) {
            $timeline[] = ['id' => 'paid', 'kind' => 'payment', 'at' => AuthService::iso($e['paid_at']), 'text' => "Payment received for {$e['order_number']}"];
        }
        if ($e['starts_at'] && strtotime($e['starts_at'] . ' UTC') <= time()) {
            $timeline[] = ['id' => 'started', 'kind' => 'started', 'at' => AuthService::iso($e['starts_at']), 'text' => 'Course started'];
        }
        foreach ($logs as $l) {
            $meta = json_decode((string) $l['metadata'], true) ?: [];
            if ($l['action'] === 'enrollments.suspended') {
                $timeline[] = ['id' => "log-{$l['id']}", 'kind' => 'suspended', 'at' => AuthService::iso($l['created_at']), 'text' => 'Enrollment suspended'];
            } elseif ($l['action'] === 'enrollments.activated' && in_array($meta['from'] ?? '', ['suspended', 'cancelled'], true)) {
                $timeline[] = ['id' => "log-{$l['id']}", 'kind' => 'reactivated', 'at' => AuthService::iso($l['created_at']),
                    'text' => ($meta['from'] === 'cancelled' ? 'Reactivated after cancellation' : 'Resumed after suspension')];
            }
        }
        if ($e['completed_at']) {
            $timeline[] = ['id' => 'completed', 'kind' => 'completed', 'at' => AuthService::iso($e['completed_at']), 'text' => 'Completed the course'];
            if ($e['certificate_code']) {
                $timeline[] = ['id' => 'certificate', 'kind' => 'certificate', 'at' => AuthService::iso($e['completed_at']),
                    'text' => "Certificate {$e['certificate_code']} on record"];
            }
        }
        if ($e['status'] === 'cancelled' && $e['cancelled_at']) {
            $timeline[] = ['id' => 'cancelled', 'kind' => 'cancelled', 'at' => AuthService::iso($e['cancelled_at']),
                'text' => 'Enrollment cancelled' . ($e['cancel_reason'] ? " — {$e['cancel_reason']}" : '')];
        }
        usort($timeline, static fn ($a, $b) => strcmp((string) $b['at'], (string) $a['at']));

        return [
            'enrollment' => self::present($e),
            // The external LMS counterpart (sync status, last error) — never credentials.
            'lms' => LmsIntegrationService::statusFor($eid),
            'student' => [
                'id' => $e['student_code'], 'name' => $e['student_name'], 'email' => (string) $e['student_email'],
                'phone' => (string) $e['student_phone'], 'city' => (string) $e['student_city'], 'status' => $e['student_status'],
            ],
            'course' => [
                'id' => (int) $e['course_id'], 'code' => $e['course_code'], 'title' => $e['course_title'],
                'status' => $e['course_status'], 'category' => $e['category_name'],
                'durationValue' => $e['duration_value'] === null ? null : (int) $e['duration_value'],
                'durationUnit' => $e['duration_unit'],
                'durationHours' => $e['duration_hours'] === null ? null : (int) $e['duration_hours'],
                'deliveryMode' => $e['delivery_mode'],
                'certificate' => (bool) $e['course_certificate'],
                'modules' => array_values(array_map(static fn ($m) => [
                    'title' => (string) ($m['title'] ?? ''), 'durationHours' => (int) ($m['durationHours'] ?? 0),
                ], json_decode((string) ($e['course_modules'] ?? '[]'), true) ?: [])),
            ],
            'timeline' => $timeline,
            'activity' => array_map(static fn ($l) => [
                'id' => 'log-' . $l['id'],
                'action' => $l['action'],
                'text' => $l['description'] . ($l['actor'] ? " · by {$l['actor']}" : ''),
                'at' => AuthService::iso($l['created_at']),
            ], $logs),
        ];
    }

    // ------------------------------------------------------------------ create

    /** POST /api/enrollments */
    public static function create(Request $request): array
    {
        $errors = [];
        $studentCode = $request->str('studentId');
        $student = $studentCode !== '' ? DB::first('SELECT id FROM students WHERE student_code = ? AND deleted_at IS NULL', [$studentCode]) : null;
        if (!$student) {
            $errors['studentId'] = $studentCode === '' ? 'Select a student.' : 'Choose an existing student.';
        }
        $courseRef = $request->input('courseId');
        $courseCode = $request->str('courseCode');
        $course = null;
        if (is_int($courseRef) || (is_string($courseRef) && ctype_digit($courseRef))) {
            $course = DB::first('SELECT id FROM courses WHERE id = ?', [(int) $courseRef]);
        } elseif ($courseCode !== '') {
            $course = DB::first('SELECT id FROM courses WHERE code = ?', [$courseCode]);
        }
        if (!$course) {
            $errors['courseId'] = ($courseRef === null || $courseRef === '') && $courseCode === '' ? 'Select a course.' : 'Choose an existing course.';
        }

        $status = $request->str('status') ?: 'active';
        if (!in_array($status, ['pending', 'active', 'completed'], true)) {
            $errors['status'] = 'New enrollments start as Pending, Active or Completed.';
        } elseif ($status === 'completed' && !PermissionMiddleware::allows($request, 'enrollments.complete')) {
            throw HttpException::forbidden("You don't have permission to record completed enrollments.");
        }
        $source = $request->str('source') ?: 'admin';
        if (!isset(self::SOURCES[$source])) {
            $errors['source'] = 'Choose a source from the list.';
        }
        $intake = $request->str('intake');
        if ($intake === '' || !Intakes::valid($intake)) {
            $errors['intake'] = 'Choose an intake from the list.';
        }

        $today = Dates::today();
        $enrolledOn = $request->str('enrolledAt') ?: $today;
        if (!self::validDate($enrolledOn)) {
            $errors['enrolledAt'] = 'Choose a valid enrollment date.';
        } elseif ($enrolledOn > $today) {
            $errors['enrolledAt'] = "The enrollment date can't be in the future.";
        } elseif ($enrolledOn < '2000-01-01') {
            $errors['enrolledAt'] = 'Choose a valid enrollment date.';
        }
        $dates = self::readDates($request, $enrolledOn, null, $errors);

        $completedOn = null;
        if ($status === 'completed') {
            $completedOn = $request->str('completedAt') ?: $today;
            if (!self::validDate($completedOn) || $completedOn > $today || (self::validDate($enrolledOn) && $completedOn < $enrolledOn)) {
                $errors['completedAt'] = 'Choose a completion date between the enrollment date and today.';
            }
        }
        $notes = $request->input('notes');
        $notes = is_scalar($notes) ? trim((string) $notes) : '';
        if (mb_strlen($notes) > 2000) {
            $errors['notes'] = 'Keep notes under 2,000 characters.';
        }
        $instructorId = self::readInstructor($request, $errors);

        // Optional link to an existing order line for this student and course.
        $orderItemId = null;
        $orderNumber = $request->str('orderNumber');
        if ($orderNumber !== '' && $student && $course) {
            $orderItemId = DB::value(
                'SELECT oi.id FROM orders o JOIN order_items oi ON oi.order_id = o.id
                  WHERE o.order_number = ? AND o.student_id = ? AND oi.course_id = ?
                    AND NOT EXISTS (SELECT 1 FROM enrollments x WHERE x.order_item_id = oi.id)
                  LIMIT 1',
                [$orderNumber, (int) $student['id'], (int) $course['id']],
            );
            if (!$orderItemId) {
                $errors['orderNumber'] = "That order doesn't belong to this student and course, or is already linked.";
            }
        }
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }

        $id = DB::transaction(fn () => self::enroll($request, (int) $student['id'], (int) $course['id'], [
            'intake' => $intake,
            'status' => $status,
            'source' => $source,
            'enrolledAt' => Dates::stamp($enrolledOn, '09:00:00'),
            'startsAt' => $dates['start'],
            'expectedEndAt' => $dates['end'],
            'completedAt' => $completedOn ? Dates::stamp($completedOn, '17:00:00') : null,
            'notes' => $notes,
            'instructorId' => $instructorId,
            'orderItemId' => $orderItemId ? (int) $orderItemId : null,
        ]));
        return self::show((string) DB::value('SELECT enrollment_code FROM enrollments WHERE id = ?', [$id]));
    }

    /**
     * The one way an enrollment is created (POST /api/enrollments, the Student "Enroll" action,
     * the student form and the CSV import). Checks the student and course, refuses a second
     * current enrollment in the same course, stores it and logs it. Call inside a transaction.
     *
     * @param array{intake?: ?string, status?: string, source?: string, enrolledAt?: string, startsAt?: ?string,
     *              expectedEndAt?: ?string, completedAt?: ?string, notes?: string, instructorId?: ?int, orderItemId?: ?int} $data
     * @return int|null the new enrollment id, or null when skipped because one already exists ($skipIfCurrent)
     */
    public static function enroll(Request $request, int $studentId, int $courseId, array $data = [], bool $skipIfCurrent = false): ?int
    {
        $student = DB::first('SELECT id, student_code, full_name, status, deleted_at FROM students WHERE id = ?', [$studentId]);
        if (!$student || $student['deleted_at'] !== null) {
            throw HttpException::validation(['studentId' => 'Choose an existing student.'], 'Validation failed.');
        }
        if ($student['status'] === 'suspended') {
            throw HttpException::validation(['studentId' => "{$student['full_name']}'s account is suspended. Reinstate it before enrolling."], 'Validation failed.');
        }
        $course = DB::first('SELECT id, code, title, status, instructor_id FROM courses WHERE id = ?', [$courseId]);
        if (!$course) {
            throw HttpException::validation(['courseId' => 'Choose an existing course.'], 'Validation failed.');
        }
        if ($course['status'] !== 'active') {
            throw HttpException::validation(['courseId' => "{$course['title']} is {$course['status']} and can't take new enrollments. Choose an active course."], 'Validation failed.');
        }
        $current = self::currentEnrollment($studentId, $courseId, null);
        if ($current) {
            if ($skipIfCurrent) {
                return null;
            }
            throw HttpException::validation(
                ['courseId' => "Already enrolled in {$course['title']} ({$current['enrollment_code']} is {$current['status']})."],
                'Validation failed.',
            );
        }

        $status = $data['status'] ?? 'active';
        $now = DB::now();
        $enrolledAt = $data['enrolledAt'] ?? $now;
        $startsAt = $data['startsAt'] ?? ($status === 'pending' ? null : $enrolledAt);
        DB::query(
            'INSERT INTO enrollments (uuid, enrollment_code, student_id, course_id, instructor_id, order_item_id, intake, status, source,
                    progress, enrolled_at, starts_at, expected_end_at, completed_at, notes, created_by, updated_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                Str::uuid(), 'TMP-' . bin2hex(random_bytes(8)), $studentId, $courseId,
                $data['instructorId'] ?? ($course['instructor_id'] === null ? null : (int) $course['instructor_id']),
                $data['orderItemId'] ?? null, ($data['intake'] ?? null) ?: null, $status, $data['source'] ?? 'admin',
                $status === 'completed' ? 100 : 0, $enrolledAt, $startsAt, $data['expectedEndAt'] ?? null,
                $status === 'completed' ? ($data['completedAt'] ?? $now) : null, ($data['notes'] ?? '') ?: null,
                $request->userId() ?: null, $request->userId() ?: null,
            ],
        );
        $id = DB::lastId();
        DB::query("UPDATE enrollments SET enrollment_code = CONCAT('ENR-', LPAD(id, 6, '0')) WHERE id = ?", [$id]);
        $code = (string) DB::value('SELECT enrollment_code FROM enrollments WHERE id = ?', [$id]);
        ActivityLogger::log(
            $request, 'enrollments.created',
            "Enrolled {$student['full_name']} ({$student['student_code']}) in {$course['title']} as {$code}"
                . (($data['intake'] ?? null) ? ' · ' . Intakes::label($data['intake']) . ' intake' : ''),
            $id,
            ['student' => $student['student_code'], 'course' => $course['code'], 'status' => $status, 'source' => $data['source'] ?? 'admin'],
            null, 'enrollment',
        );
        LoyaltyService::syncEnrollment($request, $id);
        return $id;
    }

    /**
     * Enrollment for a paid order item (Orders → Enrollment). Never duplicates: an existing
     * current enrollment in the same course without an order link is linked to the item;
     * otherwise a new one is created through enroll(). Returns the enrollment number.
     */
    public static function enrollFromOrderItem(Request $request, int $studentId, int $courseId, int $orderItemId): string
    {
        PermissionMiddleware::authorize($request, 'enrollments.create');
        $linked = DB::value('SELECT enrollment_code FROM enrollments WHERE order_item_id = ?', [$orderItemId]);
        if ($linked) {
            throw HttpException::validation(['items' => "This item is already linked to enrollment {$linked}."], "This item is already linked to enrollment {$linked}.");
        }
        $current = self::currentEnrollment($studentId, $courseId, null);
        if ($current) {
            $row = DB::first('SELECT id, enrollment_code, order_item_id FROM enrollments WHERE id = ?', [(int) $current['id']]);
            if ($row['order_item_id'] !== null) {
                throw HttpException::validation(['items' => "The student's enrollment {$row['enrollment_code']} already belongs to another order."], 'Validation failed.');
            }
            DB::query('UPDATE enrollments SET order_item_id = ?, updated_by = ? WHERE id = ?', [$orderItemId, $request->userId() ?: null, (int) $row['id']]);
            ActivityLogger::log($request, 'enrollments.updated', "Linked {$row['enrollment_code']} to its order", (int) $row['id'],
                ['fields' => ['orderItem']], null, 'enrollment');
            return (string) $row['enrollment_code'];
        }
        $id = self::enroll($request, $studentId, $courseId, ['orderItemId' => $orderItemId, 'source' => 'order', 'status' => 'active']);
        return (string) DB::value('SELECT enrollment_code FROM enrollments WHERE id = ?', [$id]);
    }

    /**
     * Sales orders reserve the seat as a pending enrollment; once the order is paid in full the
     * pending enrollments linked to its items become active (system action, logged).
     */
    public static function activateForOrder(Request $request, int $orderId): void
    {
        foreach (DB::all("SELECT e.id, e.enrollment_code FROM enrollments e JOIN order_items oi ON oi.id = e.order_item_id
                           WHERE oi.order_id = ? AND e.status = 'pending' FOR UPDATE", [$orderId]) as $e) {
            DB::query("UPDATE enrollments SET status = 'active', starts_at = COALESCE(starts_at, ?), updated_by = ? WHERE id = ? AND status = 'pending'",
                [DB::now(), $request->userId() ?: null, (int) $e['id']]);
            ActivityLogger::log($request, 'enrollments.status_changed', "{$e['enrollment_code']} activated — its order is paid", (int) $e['id'],
                ['from' => 'pending', 'to' => 'active', 'by' => 'order_paid'], null, 'enrollment');
        }
    }

    /** A cancelled / refunded order's seats that never started are cancelled with it. */
    public static function cancelPendingForOrder(Request $request, int $orderId, string $reason): void
    {
        foreach (DB::all("SELECT e.id, e.enrollment_code FROM enrollments e JOIN order_items oi ON oi.id = e.order_item_id
                           WHERE oi.order_id = ? AND e.status = 'pending' FOR UPDATE", [$orderId]) as $e) {
            DB::query("UPDATE enrollments SET status = 'cancelled', cancelled_at = ?, cancel_reason = ?, updated_by = ? WHERE id = ? AND status = 'pending'",
                [DB::now(), mb_substr($reason, 0, 255), $request->userId() ?: null, (int) $e['id']]);
            ActivityLogger::log($request, 'enrollments.status_changed', "{$e['enrollment_code']} cancelled — {$reason}", (int) $e['id'],
                ['from' => 'pending', 'to' => 'cancelled', 'reason' => $reason], null, 'enrollment');
        }
    }

    /** Books the batch start of a pending / active enrollment that hasn't started yet (Sales portal). */
    public static function scheduleStart(Request $request, int $enrollmentId, string $startsAt): void
    {
        $e = DB::first('SELECT id, enrollment_code, status, starts_at FROM enrollments WHERE id = ? FOR UPDATE', [$enrollmentId]);
        if (!$e || !in_array($e['status'], ['pending', 'active'], true)) {
            throw HttpException::validation(['batch' => 'This enrollment can no longer be scheduled.'], 'This enrollment can no longer be scheduled.');
        }
        if ($e['status'] === 'active' && $e['starts_at'] !== null && (string) $e['starts_at'] <= DB::now() && DB::value('SELECT progress FROM enrollments WHERE id = ?', [$enrollmentId]) > 0) {
            throw HttpException::validation(['batch' => 'This course has already started.'], 'This course has already started.');
        }
        DB::query('UPDATE enrollments SET starts_at = ?, updated_by = ? WHERE id = ?', [$startsAt, $request->userId() ?: null, $enrollmentId]);
        ActivityLogger::log($request, 'enrollments.updated', "{$e['enrollment_code']} placed in the batch starting " . Dates::dayOf($startsAt), $enrollmentId,
            ['fields' => ['startsAt'], 'startsAt' => $startsAt], null, 'enrollment');
    }

    /** Cancels an enrollment because its order was refunded (same lifecycle rules and logging). */
    public static function cancelForOrder(Request $request, string $code, string $reason): void
    {
        $e = self::find($code);
        $errors = self::transitionErrors($request, $e, 'cancelled', ['reason' => $reason]);
        if ($errors) {
            throw HttpException::validation($errors, (string) array_values($errors)[0]);
        }
        self::applyStatus($request, $e, 'cancelled', ['reason' => $reason]);
    }

    // ------------------------------------------------------------------ update

    /**
     * PUT /api/enrollments/{id} — start/expected dates, intake, trainer, notes, progress and
     * status. Student, course, UUID, number and order link can't be changed here (a transfer
     * would be its own operation).
     */
    public static function update(Request $request, string $code): array
    {
        $e = self::find($code);
        $body = $request->input();
        $errors = [];
        foreach (['studentId' => $e['student_code'], 'courseId' => (string) $e['course_id'], 'uuid' => $e['uuid'],
            'id' => $e['enrollment_code'], 'orderNumber' => (string) $e['order_number']] as $key => $currentValue) {
            if (array_key_exists($key, $body) && strcasecmp(trim((string) (is_scalar($body[$key]) ? $body[$key] : '')), (string) $currentValue) !== 0) {
                $errors[$key] = $key === 'studentId' || $key === 'courseId'
                    ? "The student and course of an enrollment can't be changed. Cancel it and enroll again instead."
                    : "This can't be changed.";
            }
        }

        $enrolledOn = substr((string) $e['enrolled_at'], 0, 10);
        $sets = [];
        $changed = [];
        if (array_key_exists('startDate', $body) || array_key_exists('expectedCompletionDate', $body)) {
            $dates = self::readDates($request, $enrolledOn, $e, $errors);
            foreach (['starts_at' => ['start', 'startDate'], 'expected_end_at' => ['end', 'expectedCompletionDate']] as $col => [$k, $field]) {
                if (array_key_exists($field, $body) && substr((string) $e[$col], 0, 10) !== substr((string) $dates[$k], 0, 10)) {
                    $sets[$col] = $dates[$k];
                    $changed[] = $field;
                }
            }
        }
        if (array_key_exists('intake', $body)) {
            $intake = $request->str('intake');
            if ($intake !== '' && !Intakes::valid($intake)) {
                $errors['intake'] = 'Choose an intake from the list.';
            } elseif (($intake ?: null) !== $e['intake']) {
                $sets['intake'] = $intake ?: null;
                $changed[] = 'intake';
            }
        }
        if (array_key_exists('instructorId', $body)) {
            $ins = self::readInstructor($request, $errors);
            if (!isset($errors['instructorId']) && $ins !== ($e['instructor_id'] === null ? null : (int) $e['instructor_id'])) {
                $sets['instructor_id'] = $ins;
                $changed[] = 'instructorId';
            }
        }
        if (array_key_exists('notes', $body)) {
            $notes = is_scalar($body['notes']) ? trim((string) $body['notes']) : null;
            if ($notes === null || mb_strlen($notes) > 2000) {
                $errors['notes'] = 'Keep notes under 2,000 characters.';
            } elseif (($notes ?: null) !== $e['notes']) {
                $sets['notes'] = $notes ?: null;
                $changed[] = 'notes';
            }
        }

        $targetStatus = array_key_exists('status', $body) ? $request->str('status') : $e['status'];
        $progress = null;
        if (array_key_exists('progress', $body)) {
            $p = $body['progress'];
            if (!(is_int($p) || (is_float($p) && floor($p) === $p) || (is_string($p) && ctype_digit($p))) || (int) $p > 100 || (int) $p < 0) {
                $errors['progress'] = 'Enter a whole number from 0 to 100.';
            } elseif ((int) $p !== (int) $e['progress']) {
                if (!in_array($e['status'], self::PROGRESSING, true)) {
                    $errors['progress'] = "Progress can't change on a {$e['status']} enrollment.";
                } else {
                    $progress = (int) $p;
                }
            }
        }
        $statusChange = $targetStatus !== $e['status'];
        if ($statusChange) {
            $errors += self::transitionErrors($request, $e, $targetStatus, (array) $body);
        }
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        if (!$sets && $progress === null && !$statusChange) {
            return self::show($code);
        }

        DB::transaction(function () use ($request, $e, $sets, $changed, $progress, $statusChange, $targetStatus, $body): void {
            $eid = (int) $e['id'];
            if ($progress !== null) {
                $sets['progress'] = $progress;
            }
            if ($sets) {
                $sets['updated_by'] = $request->userId() ?: null;
                DB::query(
                    'UPDATE enrollments SET ' . implode(', ', array_map(static fn ($c) => "{$c} = ?", array_keys($sets))) . ' WHERE id = ?',
                    [...array_values($sets), $eid],
                );
            }
            if ($changed) {
                ActivityLogger::log($request, 'enrollments.updated', "Updated {$e['enrollment_code']} ({$e['student_name']} · {$e['course_title']})",
                    $eid, ['fields' => $changed], null, 'enrollment');
            }
            if ($progress !== null) {
                ActivityLogger::log($request, 'enrollments.progress_updated', "Progress on {$e['enrollment_code']} set to {$progress}% (was {$e['progress']}%)",
                    $eid, ['from' => (int) $e['progress'], 'to' => $progress], null, 'enrollment');
            }
            if ($statusChange) {
                self::applyStatus($request, self::find($e['enrollment_code']), $targetStatus, $body);
            }
        });
        return self::show($code);
    }

    /** POST /api/enrollments/{id}/activate|suspend|complete|cancel — one place for the lifecycle rules. */
    public static function changeStatus(Request $request, string $code, string $to): array
    {
        $e = self::find($code);
        $body = (array) $request->input();
        if ($e['status'] === $to) {
            throw HttpException::validation(['status' => "{$e['enrollment_code']} is already {$to}."], "{$e['enrollment_code']} is already {$to}.");
        }
        $errors = self::transitionErrors($request, $e, $to, $body);
        if ($errors) {
            throw HttpException::validation($errors, (string) array_values($errors)[0]);
        }
        DB::transaction(fn () => self::applyStatus($request, $e, $to, $body));
        return self::show($code);
    }

    /** @return array<string, string> */
    private static function transitionErrors(Request $request, array $e, string $to, array $body): array
    {
        if (!in_array($to, self::STATUSES, true)) {
            return ['status' => 'Choose Pending, Active, Suspended, Completed or Cancelled.'];
        }
        if ($to === 'completed' && !PermissionMiddleware::allows($request, 'enrollments.complete')) {
            throw HttpException::forbidden("You don't have permission to complete enrollments.");
        }
        if ($to === 'cancelled' && !PermissionMiddleware::allows($request, 'enrollments.cancel')) {
            throw HttpException::forbidden("You don't have permission to cancel enrollments.");
        }
        $from = $e['status'];
        if (!in_array($to, self::TRANSITIONS[$from], true)) {
            $message = match (true) {
                $from === 'completed' => "Completed enrollments can't be changed — the completion is kept for the student's record.",
                $to === 'completed' => 'Only active enrollments can be marked as completed.',
                $to === 'suspended' => 'Only active enrollments can be suspended.',
                $to === 'pending' => "An enrollment can't go back to pending.",
                default => "A {$from} enrollment can't be changed to {$to}.",
            };
            return ['status' => $message];
        }
        $errors = [];
        if ($to === 'active' && in_array($from, ['pending', 'cancelled'], true)) {
            // Starting or restoring access: the same checks as a new enrollment.
            if ($e['course_status'] !== 'active') {
                $errors['status'] = "{$e['course_title']} is {$e['course_status']}, so this enrollment can't be activated.";
            } elseif ($e['student_status'] === 'suspended') {
                $errors['status'] = "{$e['student_name']}'s account is suspended. Reinstate it first.";
            } elseif ($other = self::currentEnrollment((int) $e['student_id'], (int) $e['course_id'], (int) $e['id'])) {
                $errors['status'] = "The student already has a current enrollment in this course ({$other['enrollment_code']}).";
            }
        }
        if ($to === 'cancelled') {
            $reason = is_scalar($body['reason'] ?? null) ? trim((string) $body['reason']) : '';
            if ($reason === '') {
                $errors['reason'] = 'Give a reason for the cancellation.';
            } elseif (mb_strlen($reason) > 255) {
                $errors['reason'] = 'Keep the reason under 255 characters.';
            }
        }
        if ($to === 'completed' && ($body['completedAt'] ?? '') !== '') {
            $d = is_string($body['completedAt']) ? $body['completedAt'] : '';
            if (!self::validDate($d) || $d > Dates::today() || $d < substr((string) $e['enrolled_at'], 0, 10)) {
                $errors['completedAt'] = 'Choose a completion date between the enrollment date and today.';
            }
        }
        if ($to === 'suspended' && is_scalar($body['reason'] ?? null) && mb_strlen((string) $body['reason']) > 255) {
            $errors['reason'] = 'Keep the reason under 255 characters.';
        }
        return $errors;
    }

    private static function applyStatus(Request $request, array $e, string $to, array $body): void
    {
        $eid = (int) $e['id'];
        $by = $request->userId() ?: null;
        $now = DB::now();
        $reason = is_scalar($body['reason'] ?? null) ? trim((string) $body['reason']) : '';
        switch ($to) {
            case 'active':
                DB::query(
                    'UPDATE enrollments SET status = ?, starts_at = COALESCE(starts_at, ?), suspended_at = NULL,
                            cancelled_at = NULL, cancel_reason = NULL, updated_by = ? WHERE id = ?',
                    ['active', $now, $by, $eid],
                );
                break;
            case 'suspended':
                DB::query('UPDATE enrollments SET status = ?, suspended_at = ?, updated_by = ? WHERE id = ?', ['suspended', $now, $by, $eid]);
                break;
            case 'completed':
                $date = is_string($body['completedAt'] ?? null) && self::validDate($body['completedAt'])
                    ? Dates::stamp($body['completedAt'], '17:00:00')
                    : $now;
                DB::query(
                    'UPDATE enrollments SET status = ?, progress = 100, completed_at = ?, suspended_at = NULL, updated_by = ? WHERE id = ?',
                    ['completed', $date, $by, $eid],
                );
                break;
            case 'cancelled':
                DB::query(
                    'UPDATE enrollments SET status = ?, cancelled_at = ?, cancel_reason = ?, updated_by = ? WHERE id = ?',
                    ['cancelled', $now, $reason, $by, $eid],
                );
                break;
        }
        [$action, $text] = match ($to) {
            'active' => ['enrollments.activated', match ($e['status']) {
                'pending' => 'Activated', 'suspended' => 'Resumed', default => 'Reactivated',
            }],
            'suspended' => ['enrollments.suspended', 'Suspended'],
            'completed' => ['enrollments.completed', 'Completed'],
            default => ['enrollments.cancelled', 'Cancelled'],
        };
        $meta = ['from' => $e['status'], 'to' => $to];
        if ($reason !== '' && in_array($to, ['cancelled', 'suspended'], true)) {
            $meta['reason'] = $reason;
        }
        ActivityLogger::log(
            $request, $action,
            "{$text} {$e['enrollment_code']} ({$e['student_name']} · {$e['course_title']})" . ($reason !== '' && $to === 'cancelled' ? " — {$reason}" : ''),
            $eid, $meta, null, 'enrollment',
        );
        // Completion points (a completed enrollment is final).
        LoyaltyService::syncEnrollment($request, $eid);
    }

    // ------------------------------------------------------------------ helpers

    /** The student's current (pending/active/suspended) enrollment in a course, if any. */
    private static function currentEnrollment(int $studentId, int $courseId, ?int $exceptId): ?array
    {
        return DB::first(
            "SELECT id, enrollment_code, status FROM enrollments
              WHERE student_id = ? AND course_id = ? AND status IN ('pending', 'active', 'suspended') AND id <> ?
              ORDER BY id DESC LIMIT 1",
            [$studentId, $courseId, $exceptId ?? 0],
        );
    }

    /**
     * Reads startDate / expectedCompletionDate (YYYY-MM-DD, empty = none). Keeps stored values
     * for fields that weren't sent.
     * @return array{start: ?string, end: ?string}
     */
    private static function readDates(Request $request, string $enrolledOn, ?array $e, array &$errors): array
    {
        $body = $request->input();
        $read = static function (string $key, ?string $stored) use ($body): array {
            if (!array_key_exists($key, $body)) {
                return [true, $stored === null ? null : substr($stored, 0, 10)];
            }
            $v = is_scalar($body[$key]) ? trim((string) $body[$key]) : null;
            if ($v === '' || $v === null && $body[$key] === null) {
                return [true, null];
            }
            return [$v !== null && self::validDate($v), $v];
        };
        [$okStart, $start] = $read('startDate', $e['starts_at'] ?? null);
        [$okEnd, $end] = $read('expectedCompletionDate', $e['expected_end_at'] ?? null);
        if (!$okStart) {
            $errors['startDate'] = 'Choose a valid start date.';
        } elseif ($start !== null && self::validDate($enrolledOn) && $start < $enrolledOn) {
            $errors['startDate'] = "The start date can't be before the enrollment date.";
        }
        if (!$okEnd) {
            $errors['expectedCompletionDate'] = 'Choose a valid expected completion date.';
        } elseif ($end !== null && $end < ($okStart && $start !== null ? $start : $enrolledOn)) {
            $errors['expectedCompletionDate'] = 'The expected completion must be after the start date.';
        } elseif ($end !== null && $end > gmdate('Y-m-d', strtotime('+10 years'))) {
            $errors['expectedCompletionDate'] = 'Choose a date within the next 10 years.';
        }
        return [
            'start' => $okStart && $start !== null ? $start . ' 09:00:00' : null,
            'end' => $okEnd && $end !== null ? $end . ' 17:00:00' : null,
        ];
    }

    private static function readInstructor(Request $request, array &$errors): ?int
    {
        $v = $request->input('instructorId');
        if ($v === null || $v === '') {
            return null;
        }
        if (!(is_int($v) || (is_string($v) && ctype_digit($v))) || !DB::value('SELECT 1 FROM course_instructors WHERE id = ?', [(int) $v])) {
            $errors['instructorId'] = 'Choose a trainer from the list.';
            return null;
        }
        return (int) $v;
    }

    private static function validDate(string $v): bool
    {
        if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $v, $m)) {
            return false;
        }
        return checkdate((int) $m[2], (int) $m[3], (int) $m[1]);
    }

    public static function find(string $code): array
    {
        $code = trim($code);
        $row = null;
        // Any UUID version: rows backfilled by MySQL UUID() are v1, new ones are v4.
        if (preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $code)) {
            $row = DB::first(self::COLUMNS . self::FROM . ' WHERE e.uuid = ?', [$code]);
        } elseif (preg_match('/^ENR-\d{1,12}$/i', $code)) {
            $row = DB::first(self::COLUMNS . self::FROM . ' WHERE e.enrollment_code = ?', [strtoupper($code)]);
        }
        if (!$row) {
            throw HttpException::notFound('Enrollment not found.');
        }
        return $row;
    }

    public static function present(array $e): array
    {
        $expected = $e['expected_end_at'] ?? null;
        $certificate = match (true) {
            $e['certificate_code'] !== null => 'issued',
            $e['status'] === 'completed' && (bool) $e['course_certificate'] => 'eligible',
            default => 'none',
        };
        return [
            'id' => $e['enrollment_code'],
            'uuid' => $e['uuid'],
            'studentId' => $e['student_code'],
            'studentName' => $e['student_name'],
            'studentEmail' => (string) $e['student_email'],
            'studentStatus' => $e['student_status'],
            'courseId' => (int) $e['course_id'],
            'courseCode' => $e['course_code'],
            'courseTitle' => $e['course_title'],
            'courseShortTitle' => $e['course_short_title'] ?: $e['course_title'],
            'courseStatus' => $e['course_status'],
            'categoryId' => $e['category_id'] === null ? null : (int) $e['category_id'],
            'categoryName' => $e['category_name'],
            'instructorId' => $e['instructor_id'] === null ? null : (int) $e['instructor_id'],
            'instructorName' => $e['instructor_name'],
            'instructorTitle' => $e['instructor_title'],
            'intake' => $e['intake'],
            'intakeLabel' => Intakes::label($e['intake']),
            'status' => $e['status'],
            'source' => $e['source'],
            'sourceLabel' => self::SOURCES[$e['source']] ?? $e['source'],
            'progress' => (int) $e['progress'],
            'enrolledAt' => AuthService::iso($e['enrolled_at']),
            'startedAt' => AuthService::iso($e['starts_at']),
            'expectedCompletionAt' => AuthService::iso($expected ?? $e['estimated_end'] ?? null),
            'expectedCompletionEstimated' => $expected === null && ($e['estimated_end'] ?? null) !== null,
            'completedAt' => AuthService::iso($e['completed_at']),
            'suspendedAt' => AuthService::iso($e['suspended_at']),
            'cancelledAt' => AuthService::iso($e['cancelled_at']),
            'cancelReason' => $e['cancel_reason'],
            'notes' => (string) $e['notes'],
            'certificate' => ['status' => $certificate, 'code' => $e['certificate_code']],
            'order' => $e['order_number'] ? [
                'number' => $e['order_number'],
                'status' => $e['order_status'],
                'placedAt' => AuthService::iso($e['order_placed_at']),
                'total' => (float) $e['order_total'],
                'paymentStatus' => $e['payment_status'],
                'paidAt' => AuthService::iso($e['paid_at']),
            ] : null,
            'createdAt' => AuthService::iso($e['created_at']),
            'updatedAt' => AuthService::iso($e['updated_at']),
        ];
    }
}
