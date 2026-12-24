<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Intakes;
use App\Helpers\Str;
use App\Helpers\Validator;
use App\Middleware\PermissionMiddleware;
use App\Models\Session;
use PDOException;

/**
 * Student Management. A student is a row in `students` linked (students.user_id) to a
 * login account with the `student` role. The public id everywhere is the learner number
 * (students.student_code, e.g. STU-10482). Archive = soft delete (deleted_at); nothing a
 * student is linked to (orders, payments, enrollments, referrals…) is ever removed.
 */
final class StudentService
{
    public const STATUSES = ['active', 'inactive', 'suspended', 'pending'];
    public const INTAKES = Intakes::ALL;

    private const GENDERS = ['male', 'female', 'other', 'undisclosed'];
    private const CONTACT = ['email', 'phone', 'whatsapp'];
    private const TYPES = ['individual', 'corporate'];
    private const PAGE_SIZES = [10, 20, 25, 50, 100];
    private const SOURCE_LABEL = [
        'direct' => 'Direct', 'referral' => 'Referral', 'affiliate' => 'Affiliate',
        'sales' => 'Sales', 'admin' => 'Admin', 'import' => 'Import',
    ];

    private const SELECT = "SELECT s.id, s.user_id, s.student_code, s.first_name, s.last_name, s.full_name, s.email,
               s.phone, s.alt_phone, s.date_of_birth, s.gender, s.national_id, s.nationality, s.preferred_contact,
               s.address, s.address_line2, s.city, s.province, s.postal_code, s.country, s.student_type, s.source,
               s.profile_photo, s.notes, s.status, s.created_by, s.deleted_at, s.created_at, s.updated_at,
               u.username, u.last_login_at, u.last_activity_at, u.status AS account_status
          FROM students s
          LEFT JOIN users u ON u.id = s.user_id";

    // ------------------------------------------------------------------ queries

    /** GET /api/students — server-side search, filters, sort and pagination. */
    public static function list(Request $request): array
    {
        [$where, $params] = self::filters($request);
        $dir = strtolower((string) $request->query('dir', 'desc')) === 'asc' ? 'ASC' : 'DESC';
        $coursesExpr = "(SELECT COUNT(*) FROM enrollments e WHERE e.student_id = s.id AND e.status <> 'cancelled')";
        $order = match ((string) $request->query('sort', 'joined')) {
            'name' => "s.full_name {$dir}",
            'id' => "s.student_code {$dir}",
            'courses' => "{$coursesExpr} {$dir}",
            'status' => "FIELD(s.status, 'active', 'pending', 'inactive', 'suspended') {$dir}",
            default => "s.created_at {$dir}",
        };

        $from = ' FROM students s LEFT JOIN users u ON u.id = s.user_id WHERE ' . implode(' AND ', $where);
        $total = (int) DB::value('SELECT COUNT(*)' . $from, $params);
        $perPage = (int) $request->query('per_page', '10');
        $perPage = in_array($perPage, self::PAGE_SIZES, true) ? $perPage : 10;
        $pages = max(1, (int) ceil($total / $perPage));
        $page = min(max(1, (int) $request->query('page', '1')), $pages);

        $rows = DB::all(
            self::SELECT . ' WHERE ' . implode(' AND ', $where) . " ORDER BY {$order}, s.id DESC LIMIT :limit OFFSET :offset",
            $params + ['limit' => $perPage, 'offset' => ($page - 1) * $perPage],
        );

        return [
            'items' => self::presentMany($rows),
            'pagination' => ['page' => $page, 'perPage' => $perPage, 'total' => $total, 'totalPages' => $pages],
            'stats' => self::stats(),
        ];
    }

    /** @return array{0: list<string>, 1: array<string, mixed>} */
    private static function filters(Request $request): array
    {
        $where = ['s.deleted_at IS NULL'];
        $params = [];

        $q = trim((string) $request->query('q', ''));
        if ($q !== '') {
            $like = '%' . addcslashes(mb_substr($q, 0, 80), '%_\\') . '%';
            $where[] = '(s.full_name LIKE :q1 OR s.email LIKE :q2 OR s.phone LIKE :q3 OR s.student_code LIKE :q4 OR s.national_id LIKE :q5)';
            foreach (['q1', 'q2', 'q3', 'q4', 'q5'] as $k) {
                $params[$k] = $like;
            }
        }
        $status = (string) $request->query('status', '');
        if (in_array($status, self::STATUSES, true)) {
            $where[] = 's.status = :status';
            $params['status'] = $status;
        }
        $course = (string) $request->query('course', '');
        if ($course !== '' && $course !== 'all') {
            $where[] = "EXISTS (SELECT 1 FROM enrollments e JOIN courses c ON c.id = e.course_id
                                 WHERE e.student_id = s.id AND e.status <> 'cancelled' AND (c.code = :course OR c.title = :course_title))";
            $params['course'] = $course;
            $params['course_title'] = $course;
        }
        $group = (string) $request->query('group', '');
        if ($group === 'none') {
            $where[] = "NOT EXISTS (SELECT 1 FROM student_group_members m JOIN student_groups g ON g.id = m.group_id
                                     WHERE m.student_id = s.id AND g.deleted_at IS NULL)";
        } elseif ($group !== '' && $group !== 'all') {
            $where[] = "EXISTS (SELECT 1 FROM student_group_members m JOIN student_groups g ON g.id = m.group_id
                                 WHERE m.student_id = s.id AND g.deleted_at IS NULL AND (g.code = :group OR g.name = :group_name))";
            $params['group'] = $group;
            $params['group_name'] = $group;
        }
        $enrollments = (string) $request->query('enrollments', '');
        $count = "(SELECT COUNT(*) FROM enrollments e WHERE e.student_id = s.id AND e.status <> 'cancelled')";
        if ($enrollments === '0' || $enrollments === '1' || $enrollments === '2') {
            $where[] = "{$count} = " . (int) $enrollments;
        } elseif ($enrollments === '3+') {
            $where[] = "{$count} >= 3";
        }
        $enrollmentStatus = (string) $request->query('enrollment_status', '');
        if (in_array($enrollmentStatus, ['active', 'pending', 'completed'], true)) {
            $where[] = 'EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id = s.id AND e.status = :estatus)';
            $params['estatus'] = $enrollmentStatus;
        }

        // Registration date: a preset, or an explicit from/to (YYYY-MM-DD, inclusive).
        $preset = (string) $request->query('registered', '');
        $from = match ($preset) {
            'this_month' => gmdate('Y-m-01 00:00:00'),
            'last_30_days' => gmdate('Y-m-d H:i:s', time() - 30 * 86400),
            'this_year' => gmdate('Y-01-01 00:00:00'),
            default => null,
        };
        $fromQ = (string) $request->query('registered_from', '');
        $toQ = (string) $request->query('registered_to', '');
        if ($from === null && self::isDate($fromQ)) {
            $from = $fromQ . ' 00:00:00';
        }
        if ($from !== null) {
            $where[] = 's.created_at >= :reg_from';
            $params['reg_from'] = $from;
        }
        if (self::isDate($toQ)) {
            $where[] = 's.created_at <= :reg_to';
            $params['reg_to'] = $toQ . ' 23:59:59';
        }
        return [$where, $params];
    }

    public static function stats(): array
    {
        $row = DB::first(
            "SELECT COUNT(*) AS total,
                    SUM(status = 'active') AS active, SUM(status = 'inactive') AS inactive,
                    SUM(status = 'suspended') AS suspended, SUM(status = 'pending') AS pending,
                    SUM(created_at >= ?) AS new_this_month,
                    SUM(EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id = students.id AND e.status = 'completed')) AS completed
               FROM students WHERE deleted_at IS NULL",
            [gmdate('Y-m-01 00:00:00')],
        ) ?? [];
        return array_map('intval', [
            'total' => $row['total'] ?? 0,
            'active' => $row['active'] ?? 0,
            'inactive' => $row['inactive'] ?? 0,
            'suspended' => $row['suspended'] ?? 0,
            'pending' => $row['pending'] ?? 0,
            'newThisMonth' => $row['new_this_month'] ?? 0,
            'completed' => $row['completed'] ?? 0,
        ]);
    }

    /** GET /api/students/options — lookups for the Student forms and filters. */
    public static function options(): array
    {
        return [
            'courses' => array_map(static fn ($c) => [
                'id' => $c['code'],
                'title' => $c['title'],
                'shortTitle' => $c['short_title'] ?: $c['title'],
                'status' => $c['status'],
                'price' => (float) $c['price'],
            ], DB::all("SELECT code, title, short_title, status, price FROM courses WHERE status <> 'archived' ORDER BY title")),
            'groups' => array_map(static fn ($g) => ['id' => $g['code'], 'name' => $g['name']],
                DB::all('SELECT code, name FROM student_groups WHERE deleted_at IS NULL ORDER BY name')),
            'intakes' => array_map(static fn ($id, $label) => ['id' => $id, 'label' => $label], array_keys(self::INTAKES), self::INTAKES),
            'statuses' => self::STATUSES,
        ];
    }

    /** GET /api/students/{id} — profile, learning summary, related records and activity. */
    public static function show(string $code): array
    {
        $s = self::find($code);
        $id = (int) $s['id'];
        $enrollments = DB::all(
            "SELECT e.enrollment_code, e.status, e.progress, e.intake, e.enrolled_at, e.completed_at, e.certificate_code,
                    c.code AS course_code, c.title AS course_title, c.short_title
               FROM enrollments e JOIN courses c ON c.id = e.course_id
              WHERE e.student_id = ? ORDER BY e.enrolled_at DESC",
            [$id],
        );
        $live = array_filter($enrollments, static fn ($e) => $e['status'] !== 'cancelled');
        $progress = $live ? (int) round(array_sum(array_column($live, 'progress')) / count($live)) : 0;

        $orders = DB::all(
            "SELECT o.order_number, o.total, o.status, o.placed_at,
                    (SELECT p.method FROM payments p WHERE p.order_id = o.id ORDER BY p.id DESC LIMIT 1) AS method,
                    (SELECT c.code FROM order_items oi JOIN courses c ON c.id = oi.course_id WHERE oi.order_id = o.id LIMIT 1) AS course_code
               FROM orders o WHERE o.student_id = ? ORDER BY o.placed_at DESC LIMIT 50",
            [$id],
        );
        $loyalty = $s['user_id'] ? DB::first('SELECT * FROM loyalty_accounts WHERE user_id = ?', [(int) $s['user_id']]) : null;
        $loyaltyHistory = $loyalty ? DB::all(
            'SELECT id, description, points, created_at FROM loyalty_transactions WHERE loyalty_account_id = ? ORDER BY id DESC LIMIT 50',
            [(int) $loyalty['id']],
        ) : [];
        // The learner's affiliate attribution: the live one, else the latest (e.g. rejected / expired).
        $referral = DB::first(
            "SELECT r.id, r.status, r.source, r.registered_at, r.affiliate_id, a.partner_code, uu.full_name FROM referrals r
               JOIN affiliates a ON a.id = r.affiliate_id JOIN users uu ON uu.id = a.user_id
              WHERE r.student_id = ? OR (r.student_id IS NULL AND r.referred_user_id = ?)
              ORDER BY r.status IN ('registered', 'qualified', 'converted') DESC, r.id DESC LIMIT 1",
            [$id, (int) ($s['user_id'] ?? 0)],
        );

        return [
            'student' => self::presentMany([$s])[0],
            'referral' => $referral ? [
                'code' => $referral['partner_code'], 'affiliate' => $referral['full_name'],
                'id' => ReferralService::number((int) $referral['id']),
                'status' => $referral['status'], 'statusLabel' => ReferralService::STATUS_LABELS[$referral['status']] ?? $referral['status'],
                'affiliateId' => AffiliateService::number((int) $referral['affiliate_id']),
                'source' => $referral['source'], 'sourceLabel' => ReferralService::SOURCES[$referral['source']] ?? $referral['source'],
                'registeredAt' => AuthService::iso($referral['registered_at']),
            ] : null,
            'enrollments' => array_map(static fn ($e) => [
                'id' => $e['enrollment_code'],
                'courseId' => $e['course_code'],
                'courseTitle' => $e['course_title'],
                'courseShortTitle' => $e['short_title'] ?: $e['course_title'],
                'intake' => $e['intake'],
                'intakeLabel' => self::INTAKES[$e['intake']] ?? $e['intake'],
                'status' => $e['status'],
                'progress' => (int) $e['progress'],
                'enrolledAt' => AuthService::iso($e['enrolled_at']),
                'completedAt' => AuthService::iso($e['completed_at']),
                'certificateCode' => $e['certificate_code'],
            ], $enrollments),
            'summary' => [
                'enrolled' => count($live),
                'active' => count(array_filter($live, static fn ($e) => in_array($e['status'], ['active', 'pending'], true))),
                'completed' => count(array_filter($live, static fn ($e) => $e['status'] === 'completed')),
                'overallProgress' => $progress,
                'certificates' => count(array_filter($enrollments, static fn ($e) => $e['certificate_code'] !== null)),
                'totalSpend' => (float) DB::value("SELECT COALESCE(SUM(total), 0) FROM orders WHERE student_id = ? AND status = 'paid'", [$id]),
            ],
            'orders' => array_map(static fn ($o) => [
                'id' => $o['order_number'],
                'courseId' => $o['course_code'],
                'amount' => (float) $o['total'],
                'status' => $o['status'],
                'method' => $o['method'],
                'date' => AuthService::iso($o['placed_at']),
            ], $orders),
            'loyalty' => [
                'points' => (int) ($loyalty['points_balance'] ?? 0),
                'lifetimePoints' => (int) ($loyalty['lifetime_points'] ?? 0),
                'tier' => $loyalty['tier'] ?? null,
                'nextTier' => $loyalty ? LoyaltyService::memberSummary($loyalty)['nextTier'] : null,
                'history' => array_map(static fn ($h) => [
                    'id' => LoyaltyService::txNumber((int) $h['id']),
                    'description' => $h['description'],
                    'points' => (int) $h['points'],
                    'date' => AuthService::iso($h['created_at']),
                ], $loyaltyHistory),
            ],
            'activity' => self::activity($s),
        ];
    }

    /** What was done to the student's record, plus what they did with their account. */
    private static function activity(array $s): array
    {
        $rows = DB::all(
            "SELECT l.id, l.action, l.description, l.created_at, l.user_id, a.full_name AS actor
               FROM user_activity_logs l LEFT JOIN users a ON a.id = l.user_id
              WHERE (l.target_type = 'student' AND l.target_id = :sid) OR (l.user_id = :uid AND l.module = 'auth')
                 OR (l.target_type = 'enrollment' AND l.target_id IN (SELECT id FROM enrollments WHERE student_id = :sid2))
              ORDER BY l.created_at DESC, l.id DESC LIMIT 30",
            ['sid' => (int) $s['id'], 'uid' => (int) ($s['user_id'] ?? 0), 'sid2' => (int) $s['id']],
        );
        return array_map(static function ($r) use ($s) {
            $kind = match (true) {
                in_array($r['action'], ['students.created', 'students.imported_row', 'auth.registered'], true) => 'registration',
                str_starts_with($r['action'], 'auth.login') => 'login',
                str_contains($r['action'], 'enroll') => 'enrollment',
                default => 'profile',
            };
            $byOther = $r['actor'] && (int) $r['user_id'] !== (int) ($s['user_id'] ?? 0);
            return [
                'id' => 'log-' . $r['id'],
                'action' => $r['action'],
                'kind' => $kind,
                'text' => $r['description'] . ($byOther ? " · by {$r['actor']}" : ''),
                'at' => AuthService::iso($r['created_at']),
            ];
        }, $rows);
    }

    // ------------------------------------------------------------------ writes

    /** POST /api/students */
    public static function create(Request $request): array
    {
        $in = self::readInput($request);
        $errors = self::validate($in, null, true);
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        $photo = $in['photo'] !== null && str_starts_with($in['photo'], 'data:') ? PhotoStorage::storeDataUrl($in['photo']) : null;
        try {
            $id = DB::transaction(fn () => self::insertStudent($request, $in, 'admin', $photo));
        } catch (PDOException $e) {
            PhotoStorage::delete($photo);
            throw self::duplicateOr($e);
        }
        return self::presentMany([self::findById($id)])[0];
    }

    /**
     * Inserts the login account, the student, group link and enrollments. Runs inside the
     * caller's transaction. Shared by create and import.
     */
    public static function insertStudent(Request $request, array $in, string $source, ?string $photo): int
    {
        $code = $in['learnerNumber'] ?: self::nextCode();
        $fullName = trim("{$in['firstName']} {$in['lastName']}");
        $password = $in['temporaryPassword'] !== '' ? $in['temporaryPassword'] : Str::token(); // unusable random secret
        DB::query(
            "INSERT INTO users (uuid, full_name, email, username, phone, password_hash, must_change_password, role_id, city, status, created_by)
             VALUES (?, ?, ?, ?, ?, ?, 1, (SELECT id FROM roles WHERE slug = 'student'), ?, ?, ?)",
            [
                Str::uuid(), $fullName, $in['email'], $in['username'] ?: null, $in['phone'],
                password_hash($password, PASSWORD_DEFAULT), $in['address']['city'] ?: null,
                $in['status'], $request->userId() ?: null,
            ],
        );
        $userId = DB::lastId();
        DB::query(
            'INSERT INTO students (user_id, student_code, first_name, last_name, full_name, email, phone, alt_phone, date_of_birth,
                                   gender, national_id, nationality, preferred_contact, address, address_line2, city, province,
                                   postal_code, country, student_type, source, profile_photo, notes, status, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                $userId, $code, $in['firstName'], $in['lastName'], $fullName, $in['email'], $in['phone'],
                $in['altPhone'] ?: null, $in['dateOfBirth'] ?: null, $in['gender'] ?: null, $in['nationalId'] ?: null,
                $in['nationality'] ?: null, $in['preferredContact'], $in['address']['line1'] ?: null,
                $in['address']['line2'] ?: null, $in['address']['city'] ?: null, $in['address']['province'] ?: null,
                $in['address']['postalCode'] ?: null, $in['address']['country'] ?: null, $in['studentType'], $source,
                $photo, $in['notes'] ?: null, $in['status'], $request->userId() ?: null,
            ],
        );
        $id = DB::lastId();
        LoyaltyService::openAccount($userId);
        if ($in['groupId']) {
            self::setGroup($request, $id, $in['groupId'], false);
        }
        foreach ($in['enrollments'] as $e) {
            self::addEnrollment($request, $id, $e['courseId'], $e['intake'], false, isset(EnrollmentService::SOURCES[$source]) ? $source : 'admin');
        }
        ActivityLogger::log(
            $request,
            $source === 'import' ? 'students.imported_row' : 'students.created',
            ($source === 'import' ? 'Imported' : 'Created') . " student {$fullName} ({$code})",
            $id,
            ['status' => $in['status'], 'source' => $source, 'hasPassword' => $in['temporaryPassword'] !== ''],
            null,
            'student',
        );
        return $id;
    }

    /** PUT /api/students/{id} — learner number, source and account links can't be changed. */
    public static function update(Request $request, string $code): array
    {
        $s = self::find($code);
        $in = self::readInput($request);
        $in['learnerNumber'] = '';
        $errors = self::validate($in, $s, false);
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        $photo = $s['profile_photo'];
        $newPhoto = null;
        if ($in['photo'] === null) {
            $photo = null;
        } elseif (str_starts_with($in['photo'], 'data:')) {
            $photo = $newPhoto = PhotoStorage::storeDataUrl($in['photo']);
        }

        $fullName = trim("{$in['firstName']} {$in['lastName']}");
        $compare = [
            'name' => [$s['full_name'], $fullName], 'email' => [$s['email'], $in['email']], 'phone' => [$s['phone'], $in['phone']],
            'altPhone' => [$s['alt_phone'], $in['altPhone']], 'dateOfBirth' => [$s['date_of_birth'], $in['dateOfBirth']],
            'gender' => [$s['gender'], $in['gender']], 'nationalId' => [$s['national_id'], $in['nationalId']],
            'nationality' => [$s['nationality'], $in['nationality']], 'preferredContact' => [$s['preferred_contact'], $in['preferredContact']],
            'address' => [
                implode('|', [$s['address'], $s['address_line2'], $s['city'], $s['province'], $s['postal_code'], $s['country']]),
                implode('|', $in['address']),
            ],
            'studentType' => [$s['student_type'], $in['studentType']], 'notes' => [$s['notes'], $in['notes']],
            'username' => [$s['username'], $in['username']], 'photo' => [$s['profile_photo'], $photo],
        ];
        $changed = array_keys(array_filter($compare, static fn ($p) => (string) $p[0] !== (string) $p[1]));

        try {
            DB::transaction(function () use ($request, $s, $in, $fullName, $photo, $changed): void {
                DB::query(
                    'UPDATE students SET first_name = ?, last_name = ?, full_name = ?, email = ?, phone = ?, alt_phone = ?,
                            date_of_birth = ?, gender = ?, national_id = ?, nationality = ?, preferred_contact = ?, address = ?,
                            address_line2 = ?, city = ?, province = ?, postal_code = ?, country = ?, student_type = ?,
                            profile_photo = ?, notes = ?
                      WHERE id = ?',
                    [
                        $in['firstName'], $in['lastName'], $fullName, $in['email'], $in['phone'], $in['altPhone'] ?: null,
                        $in['dateOfBirth'] ?: null, $in['gender'] ?: null, $in['nationalId'] ?: null, $in['nationality'] ?: null,
                        $in['preferredContact'], $in['address']['line1'] ?: null, $in['address']['line2'] ?: null,
                        $in['address']['city'] ?: null, $in['address']['province'] ?: null, $in['address']['postalCode'] ?: null,
                        $in['address']['country'] ?: null, $in['studentType'], $photo, $in['notes'] ?: null, (int) $s['id'],
                    ],
                );
                if ($s['user_id']) {
                    DB::query(
                        'UPDATE users SET full_name = ?, email = ?, username = ?, phone = ?, city = ? WHERE id = ?',
                        [$fullName, $in['email'], $in['username'] ?: null, $in['phone'], $in['address']['city'] ?: null, (int) $s['user_id']],
                    );
                }
                if ($changed) {
                    ActivityLogger::log($request, 'students.updated', 'Updated ' . implode(', ', $changed), (int) $s['id'], ['fields' => $changed], null, 'student');
                }
                if ($in['status'] !== $s['status']) {
                    self::applyStatus($request, [$s], $in['status']);
                }
                if ($in['groupProvided']) {
                    $current = DB::value(
                        'SELECT g.code FROM student_group_members m JOIN student_groups g ON g.id = m.group_id
                          WHERE m.student_id = ? AND g.deleted_at IS NULL ORDER BY m.id LIMIT 1',
                        [(int) $s['id']],
                    );
                    if ((string) $current !== (string) $in['groupId']) {
                        self::setGroup($request, (int) $s['id'], $in['groupId'], true);
                    }
                }
                foreach ($in['enrollments'] as $e) {
                    self::addEnrollment($request, (int) $s['id'], $e['courseId'], $e['intake'], true);
                }
            });
        } catch (PDOException $e) {
            PhotoStorage::delete($newPhoto);
            throw self::duplicateOr($e);
        }
        if ($photo !== $s['profile_photo']) {
            PhotoStorage::delete($s['profile_photo']);
        }
        return self::presentMany([self::findById((int) $s['id'])])[0];
    }

    /** activate / deactivate / suspend — one student. */
    public static function setStatus(Request $request, string $code, string $status): array
    {
        $s = self::find($code);
        DB::transaction(fn () => self::applyStatus($request, [$s], $status));
        return self::presentMany([self::findById((int) $s['id'])])[0];
    }

    /**
     * The one place student status changes: student row + login account stay in step,
     * a student who loses access is signed out, and each change is logged.
     * @param list<array<string, mixed>> $students
     */
    public static function applyStatus(Request $request, array $students, string $status): int
    {
        if (!in_array($status, self::STATUSES, true)) {
            throw HttpException::validation(['status' => 'Choose a valid status.']);
        }
        $changed = 0;
        foreach ($students as $s) {
            if ($s['status'] === $status) {
                continue;
            }
            DB::query('UPDATE students SET status = ? WHERE id = ?', [$status, (int) $s['id']]);
            if ($s['user_id']) {
                DB::query('UPDATE users SET status = ? WHERE id = ?', [$status, (int) $s['user_id']]);
                if ($status !== 'active') {
                    Session::revokeAllFor((int) $s['user_id']);
                }
            }
            [$action, $verb] = match ($status) {
                'active' => ['students.activated', 'Activated'],
                'inactive' => ['students.deactivated', 'Deactivated'],
                'suspended' => ['students.suspended', 'Suspended'],
                default => ['students.marked_pending', 'Marked as pending:'],
            };
            ActivityLogger::log($request, $action, "{$verb} {$s['full_name']} ({$s['student_code']})", (int) $s['id'], [
                'from' => $s['status'], 'to' => $status,
            ], null, 'student');
            $changed++;
        }
        return $changed;
    }

    /** DELETE /api/students/{id} — archive (soft delete); linked records are kept. */
    public static function archive(Request $request, string $code): array
    {
        $s = self::find($code);
        $kept = DB::transaction(fn () => self::archiveRows($request, [$s]));
        return ['id' => $s['student_code'], 'archived' => true, 'keptRecords' => $kept];
    }

    /** @param list<array<string, mixed>> $students @return array<string, int> totals of linked records kept */
    private static function archiveRows(Request $request, array $students): array
    {
        $totals = ['enrollments' => 0, 'orders' => 0, 'payments' => 0, 'referrals' => 0, 'commissions' => 0];
        foreach ($students as $s) {
            $id = (int) $s['id'];
            $uid = (int) ($s['user_id'] ?? 0);
            $kept = [
                'enrollments' => (int) DB::value('SELECT COUNT(*) FROM enrollments WHERE student_id = ?', [$id]),
                'orders' => (int) DB::value('SELECT COUNT(*) FROM orders WHERE student_id = ?', [$id]),
                'payments' => (int) DB::value('SELECT COUNT(*) FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.student_id = ?', [$id]),
                'referrals' => (int) DB::value('SELECT COUNT(*) FROM referrals WHERE referred_user_id = ?', [$uid]),
                'commissions' => (int) DB::value('SELECT COUNT(*) FROM commissions c JOIN orders o ON o.id = c.order_id WHERE o.student_id = ?', [$id]),
            ];
            foreach ($kept as $k => $n) {
                $totals[$k] += $n;
            }
            DB::query('UPDATE students SET deleted_at = ? WHERE id = ?', [DB::now(), $id]);
            if ($uid) {
                // The login goes too (the email stays reserved), and any open session ends.
                DB::query("UPDATE users SET status = 'inactive', deleted_at = ? WHERE id = ?", [DB::now(), $uid]);
                Session::revokeAllFor($uid);
            }
            ActivityLogger::log($request, 'students.archived', "Archived {$s['full_name']} ({$s['student_code']})", $id, [
                'keptRecords' => $kept,
            ], null, 'student');
        }
        return $totals;
    }

    /** POST /api/students/bulk — {action, ids[], groupId?}; each action checks its own permission. */
    public static function bulk(Request $request): array
    {
        $action = $request->str('action');
        $ids = $request->input('ids');
        if (!is_array($ids) || !$ids || count($ids) > 500 || array_filter($ids, static fn ($v) => !is_string($v))) {
            throw HttpException::validation(['ids' => 'Select between 1 and 500 students.']);
        }
        $marks = implode(',', array_fill(0, count($ids), '?'));
        $students = DB::all(self::SELECT . " WHERE s.deleted_at IS NULL AND s.student_code IN ({$marks})", array_values($ids));
        if (!$students) {
            throw HttpException::notFound('None of the selected students were found.');
        }

        $count = DB::transaction(function () use ($request, $action, $students): int {
            switch ($action) {
                case 'activate':
                case 'deactivate':
                case 'suspend':
                case 'pending':
                    PermissionMiddleware::authorize($request, 'students.edit');
                    $status = ['activate' => 'active', 'deactivate' => 'inactive', 'suspend' => 'suspended', 'pending' => 'pending'][$action];
                    return self::applyStatus($request, $students, $status);
                case 'archive':
                    PermissionMiddleware::authorize($request, 'students.delete');
                    self::archiveRows($request, $students);
                    return count($students);
                case 'assign_group':
                    PermissionMiddleware::authorize($request, 'students.groups');
                    $group = $request->str('groupId') ?: null;
                    foreach ($students as $s) {
                        self::setGroup($request, (int) $s['id'], $group, true);
                    }
                    return count($students);
                default:
                    throw HttpException::validation(['action' => 'Unknown bulk action.']);
            }
        });
        return ['action' => $action, 'affected' => $count];
    }

    // ------------------------------------------------------------------ groups & enrollments helpers

    /**
     * Makes `$groupCode` the student's group ($exclusive removes other memberships) or, when
     * null, removes them from every group. Logged on the student.
     */
    public static function setGroup(Request $request, int $studentId, ?string $groupCode, bool $exclusive): void
    {
        $group = $groupCode ? DB::first('SELECT id, name FROM student_groups WHERE code = ? AND deleted_at IS NULL', [$groupCode]) : null;
        if ($groupCode && !$group) {
            throw HttpException::validation(['groupId' => 'Choose an existing group.']);
        }
        if ($exclusive || !$group) {
            $leaving = DB::all(
                'SELECT g.id, g.name FROM student_group_members m JOIN student_groups g ON g.id = m.group_id
                  WHERE m.student_id = ? AND g.deleted_at IS NULL' . ($group ? ' AND g.id <> ' . (int) $group['id'] : ''),
                [$studentId],
            );
            foreach ($leaving as $g) {
                DB::query('DELETE FROM student_group_members WHERE group_id = ? AND student_id = ?', [(int) $g['id'], $studentId]);
                ActivityLogger::log($request, 'students.group_removed', "Removed from group {$g['name']}", $studentId, ['group' => $g['name']], null, 'student');
            }
        }
        if ($group) {
            $exists = DB::value('SELECT 1 FROM student_group_members WHERE group_id = ? AND student_id = ?', [(int) $group['id'], $studentId]);
            if (!$exists) {
                DB::query('INSERT INTO student_group_members (group_id, student_id, added_by) VALUES (?, ?, ?)', [(int) $group['id'], $studentId, $request->userId() ?: null]);
                ActivityLogger::log($request, 'students.group_added', "Added to group {$group['name']}", $studentId, ['group' => $group['name']], null, 'student');
            }
        }
    }

    /** POST /api/students/{id}/enroll {courseId, intake} — the profile's "Enroll in a course" action. */
    public static function enroll(Request $request, string $code): array
    {
        PermissionMiddleware::authorize($request, 'enrollments.create');
        $s = self::find($code);
        $courseId = $request->str('courseId');
        $intake = $request->str('intake');
        $errors = [];
        if (!DB::value("SELECT 1 FROM courses WHERE code = ? AND status = 'active'", [$courseId])) {
            $errors['courseId'] = 'Choose an active course.';
        }
        if ($intake === '' || !isset(self::INTAKES[$intake])) {
            $errors['intake'] = 'Choose an intake from the list.';
        }
        if ($errors) {
            throw HttpException::validation($errors, 'Validation failed.');
        }
        try {
            DB::transaction(fn () => self::addEnrollment($request, (int) $s['id'], $courseId, $intake, false));
        } catch (HttpException $e) {
            throw $e->errors ? HttpException::validation(['courseId' => (string) array_values($e->errors)[0]], 'Validation failed.') : $e;
        }
        return self::show($code);
    }

    /**
     * Enrols a student from the Student form, import or "Enroll" action. The Enrollment module
     * owns the rules (active course, no duplicate current enrollment, logging); this only maps
     * the Student pages' course code to the course.
     */
    private static function addEnrollment(Request $request, int $studentId, string $courseCode, string $intake, bool $skipIfActive, string $source = 'admin'): void
    {
        $courseId = DB::value('SELECT id FROM courses WHERE code = ?', [$courseCode]);
        if (!$courseId) {
            throw HttpException::validation(['enrollments' => 'Choose an existing course.']);
        }
        try {
            EnrollmentService::enroll($request, $studentId, (int) $courseId, ['intake' => $intake ?: null, 'source' => $source], $skipIfActive);
        } catch (HttpException $e) {
            throw $e->errors ? HttpException::validation(['enrollments' => (string) array_values($e->errors)[0]]) : $e;
        }
    }
    /** Next free learner number (STU-#####). Unique index guards against races. */
    public static function nextCode(): string
    {
        $max = (int) DB::value("SELECT MAX(CAST(SUBSTRING(student_code, 5) AS UNSIGNED)) FROM students WHERE student_code LIKE 'STU-%'");
        return 'STU-' . max(10001, $max + 1);
    }

    // ------------------------------------------------------------------ validation

    /** @return array<string, mixed> */
    private static function readInput(Request $request): array
    {
        $address = $request->input('address');
        $address = is_array($address) ? $address : [];
        $a = static fn (string $k) => is_scalar($address[$k] ?? null) ? trim((string) $address[$k]) : '';
        $enrollments = $request->input('enrollments');
        $photo = $request->input('photo');
        $all = (array) $request->input();
        return [
            'firstName' => preg_replace('/\s+/', ' ', $request->str('firstName')) ?? '',
            'lastName' => preg_replace('/\s+/', ' ', $request->str('lastName')) ?? '',
            'email' => mb_strtolower($request->str('email')),
            'phone' => $request->str('phone'),
            'altPhone' => $request->str('altPhone'),
            'dateOfBirth' => $request->str('dateOfBirth'),
            'gender' => mb_strtolower($request->str('gender')),
            'nationalId' => $request->str('nationalId'),
            'nationality' => $request->str('nationality'),
            'preferredContact' => $request->str('preferredContact') ?: 'email',
            'address' => [
                'line1' => $a('line1'), 'line2' => $a('line2'), 'city' => $a('city'),
                'province' => $a('province'), 'postalCode' => $a('postalCode'), 'country' => $a('country'),
            ],
            'username' => mb_strtolower($request->str('username')),
            'temporaryPassword' => $request->text('temporaryPassword'),
            'status' => $request->str('status') ?: 'active',
            'studentType' => $request->str('studentType') ?: 'individual',
            'learnerNumber' => strtoupper($request->str('learnerNumber')),
            'groupId' => $request->str('groupId') ?: null,
            'groupProvided' => array_key_exists('groupId', $all),
            'enrollments' => is_array($enrollments) ? array_values(array_filter(array_map(static fn ($e) => is_array($e) ? [
                'courseId' => trim((string) ($e['courseId'] ?? '')),
                'intake' => trim((string) ($e['intake'] ?? '')),
            ] : null, $enrollments), static fn ($e) => $e && $e['courseId'] !== '')) : [],
            'notes' => $request->str('notes'),
            'photo' => is_string($photo) && $photo !== '' ? $photo : null,
        ];
    }

    /** @return array<string, string> field => message ("address.city" for nested fields) */
    public static function validate(array $in, ?array $self, bool $creating, bool $requireCity = true): array
    {
        $name = static function (string $v, string $label): ?string {
            if ($v === '') {
                return "{$label} is required.";
            }
            if (mb_strlen($v) > 60) {
                return "Keep the {$label} under 60 characters.";
            }
            return preg_match("/^[\\p{L}][\\p{L}\\p{M} .'-]*$/u", $v) ? null : "Use letters only in the " . mb_strtolower($label) . '.';
        };
        $e = array_filter([
            'firstName' => $name($in['firstName'], 'First name'),
            'lastName' => $name($in['lastName'], 'Last name'),
            'email' => Validator::email($in['email']),
            'phone' => Validator::phone($in['phone']),
            'altPhone' => $in['altPhone'] !== '' ? Validator::phone($in['altPhone']) : null,
        ]);
        if (!isset($e['email'])) {
            $sid = $self ? (int) $self['id'] : 0;
            $uid = $self ? (int) ($self['user_id'] ?? 0) : 0;
            $student = DB::first('SELECT student_code, deleted_at FROM students WHERE email = ? AND id <> ?', [$in['email'], $sid]);
            $user = DB::first('SELECT id FROM users WHERE email = ? AND id <> ?', [$in['email'], $uid]);
            if ($student) {
                $e['email'] = $student['deleted_at']
                    ? "This email belongs to an archived student ({$student['student_code']})."
                    : "{$student['student_code']} already uses this email.";
            } elseif ($user) {
                $e['email'] = 'Another account already uses this email.';
            }
        }
        if ($in['dateOfBirth'] !== '') {
            if (!self::isDate($in['dateOfBirth'])) {
                $e['dateOfBirth'] = 'Enter a valid date (YYYY-MM-DD).';
            } elseif ($in['dateOfBirth'] > gmdate('Y-m-d', time() - 10 * 365 * 86400) || $in['dateOfBirth'] < '1900-01-01') {
                $e['dateOfBirth'] = 'Enter a realistic date of birth.';
            }
        }
        if ($in['gender'] !== '' && !in_array($in['gender'], self::GENDERS, true)) {
            $e['gender'] = 'Choose a gender from the list.';
        }
        if (!in_array($in['preferredContact'], self::CONTACT, true)) {
            $e['preferredContact'] = 'Choose a contact method.';
        }
        foreach (['nationalId' => 30, 'nationality' => 60] as $k => $max) {
            if (mb_strlen($in[$k]) > $max) {
                $e[$k] = "Keep it under {$max} characters.";
            }
        }
        foreach (['line1' => 255, 'line2' => 255, 'city' => 80, 'province' => 80, 'postalCode' => 20, 'country' => 80] as $k => $max) {
            if (mb_strlen($in['address'][$k]) > $max) {
                $e["address.{$k}"] = "Keep it under {$max} characters.";
            }
        }
        if ($requireCity && $in['address']['city'] === '') {
            $e['address.city'] = 'City is required.';
        }
        if (!in_array($in['status'], self::STATUSES, true)) {
            $e['status'] = 'Choose a status.';
        }
        if (!in_array($in['studentType'], self::TYPES, true)) {
            $e['studentType'] = 'Choose a student type.';
        }
        if ($in['username'] !== '') {
            if (!preg_match('/^[a-z0-9._-]{3,30}$/', $in['username'])) {
                $e['username'] = 'Use 3–30 lowercase letters, numbers, dots, dashes or underscores.';
            } elseif (DB::value('SELECT 1 FROM users WHERE username = ? AND id <> ?', [$in['username'], $self ? (int) ($self['user_id'] ?? 0) : 0])) {
                $e['username'] = 'This username is taken.';
            }
        }
        if ($creating) {
            if ($in['learnerNumber'] !== '') {
                if (!preg_match('/^STU-\d{4,8}$/', $in['learnerNumber'])) {
                    $e['learnerNumber'] = 'Use the format STU-12345.';
                } elseif (DB::value('SELECT 1 FROM students WHERE student_code = ?', [$in['learnerNumber']])) {
                    $e['learnerNumber'] = 'This learner number is already in use.';
                }
            }
            if ($in['temporaryPassword'] !== '' && ($p = Validator::password($in['temporaryPassword']))) {
                $e['temporaryPassword'] = $p;
            }
        }
        if ($in['groupId'] && !DB::value('SELECT 1 FROM student_groups WHERE code = ? AND deleted_at IS NULL', [$in['groupId']])) {
            $e['groupId'] = 'Choose an existing group.';
        }
        if (count($in['enrollments']) > 10) {
            $e['enrollments'] = 'Add at most 10 courses at a time.';
        }
        foreach ($in['enrollments'] as $i => $en) {
            if (!DB::value("SELECT 1 FROM courses WHERE code = ? AND status = 'active'", [$en['courseId']])) {
                $e["enrollments.{$i}.courseId"] = 'Choose an active course.';
            }
            if ($en['intake'] !== '' && !isset(self::INTAKES[$en['intake']])) {
                $e["enrollments.{$i}.intake"] = 'Choose an intake from the list.';
            }
        }
        if (mb_strlen($in['notes']) > 2000) {
            $e['notes'] = 'Keep notes under 2,000 characters.';
        }
        if ($in['photo'] !== null && !str_starts_with($in['photo'], 'data:') && !str_contains($in['photo'], '/api/files/avatars/')) {
            $e['photo'] = 'Upload a JPG, PNG or WebP image.';
        }
        return $e;
    }

    private static function duplicateOr(PDOException $e): \Throwable
    {
        if (($e->errorInfo[1] ?? null) === 1062) {
            $msg = $e->getMessage();
            return match (true) {
                str_contains($msg, 'username') => HttpException::validation(['username' => 'This username is taken.'], 'Validation failed.'),
                str_contains($msg, 'student_code') || str_contains($msg, 'uq_students_code') => HttpException::validation(['learnerNumber' => 'This learner number is already in use.'], 'Validation failed.'),
                default => HttpException::validation(['email' => 'Another account already uses this email.'], 'Validation failed.'),
            };
        }
        return $e;
    }

    private static function isDate(string $v): bool
    {
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $v)) {
            return false;
        }
        [$y, $m, $d] = array_map('intval', explode('-', $v));
        return checkdate($m, $d, $y);
    }

    // ------------------------------------------------------------------ lookups & presentation

    public static function find(string $code): array
    {
        $s = preg_match('/^STU-\d{1,10}$/', $code)
            ? DB::first(self::SELECT . ' WHERE s.student_code = ? AND s.deleted_at IS NULL', [$code])
            : null;
        if (!$s) {
            throw HttpException::notFound('Student not found.');
        }
        return $s;
    }

    private static function findById(int $id): array
    {
        return DB::first(self::SELECT . ' WHERE s.id = ?', [$id]) ?? throw HttpException::notFound('Student not found.');
    }

    /** @param list<array<string, mixed>> $rows */
    public static function presentMany(array $rows): array
    {
        if (!$rows) {
            return [];
        }
        $ids = array_map(static fn ($r) => (int) $r['id'], $rows);
        $marks = implode(',', array_fill(0, count($ids), '?'));
        $groups = [];
        foreach (DB::all(
            "SELECT m.student_id, g.code, g.name FROM student_group_members m JOIN student_groups g ON g.id = m.group_id
              WHERE g.deleted_at IS NULL AND m.student_id IN ({$marks}) ORDER BY m.id",
            $ids,
        ) as $g) {
            $groups[(int) $g['student_id']][] = ['id' => $g['code'], 'name' => $g['name']];
        }
        $courses = [];
        foreach (DB::all(
            "SELECT e.student_id, e.status, e.progress, c.code, c.title, c.short_title
               FROM enrollments e JOIN courses c ON c.id = e.course_id
              WHERE e.student_id IN ({$marks}) AND e.status <> 'cancelled' ORDER BY e.enrolled_at",
            $ids,
        ) as $c) {
            $courses[(int) $c['student_id']][] = [
                'id' => $c['code'], 'title' => $c['title'], 'shortTitle' => $c['short_title'] ?: $c['title'],
                'status' => $c['status'], 'progress' => (int) $c['progress'],
            ];
        }

        return array_map(static function (array $s) use ($groups, $courses) {
            $id = (int) $s['id'];
            $myCourses = $courses[$id] ?? [];
            $statuses = array_column($myCourses, 'status');
            $active = count(array_filter($statuses, static fn ($x) => in_array($x, ['active', 'pending'], true)));
            $completed = count(array_filter($statuses, static fn ($x) => $x === 'completed'));
            $enrollmentStatus = match (true) {
                !$myCourses => 'none',
                in_array('active', $statuses, true) => 'active',
                in_array('pending', $statuses, true) => 'pending',
                default => 'completed',
            };
            $myGroups = $groups[$id] ?? [];
            return [
                'id' => $s['student_code'],
                'firstName' => $s['first_name'],
                'lastName' => $s['last_name'],
                'name' => $s['full_name'],
                'email' => (string) $s['email'],
                'phone' => (string) $s['phone'],
                'altPhone' => (string) $s['alt_phone'],
                'photo' => $s['profile_photo'] ? TeamService::photoUrl(['profile_photo' => $s['profile_photo']]) : null,
                'dateOfBirth' => $s['date_of_birth'],
                'gender' => $s['gender'],
                'nationalId' => (string) $s['national_id'],
                'nationality' => (string) $s['nationality'],
                'preferredContact' => $s['preferred_contact'],
                'address' => [
                    'line1' => (string) $s['address'], 'line2' => (string) $s['address_line2'], 'city' => (string) $s['city'],
                    'province' => (string) $s['province'], 'postalCode' => (string) $s['postal_code'], 'country' => (string) $s['country'],
                ],
                'username' => (string) $s['username'],
                'status' => $s['status'] === 'graduated' ? 'inactive' : $s['status'],
                'studentType' => $s['student_type'],
                'source' => self::SOURCE_LABEL[$s['source']] ?? 'Direct',
                'groups' => $myGroups,
                'groupId' => $myGroups[0]['id'] ?? null,
                'groupName' => $myGroups[0]['name'] ?? null,
                'courses' => $myCourses,
                'coursesCount' => count($myCourses),
                'activeEnrollments' => $active,
                'completedCourses' => $completed,
                'enrollmentStatus' => $enrollmentStatus,
                'notes' => (string) $s['notes'],
                'hasAccount' => $s['user_id'] !== null,
                'joinedAt' => AuthService::iso($s['created_at']),
                'lastActiveAt' => AuthService::iso($s['last_activity_at']),
            ];
        }, $rows);
    }
}
