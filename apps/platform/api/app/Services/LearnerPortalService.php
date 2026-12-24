<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Money;
use App\Helpers\SqlParams;

/**
 * The learner portal (/api/learner/*): the signed-in learner's own courses, enrollments, orders,
 * certificates, activity and profile — read models over the module tables.
 *
 * Who the learner is comes from the session only (users → students.user_id); nothing in a URL
 * or body can point at another student. Learning itself — content, progress, completion — happens
 * in the external LMS (LmsIntegrationService): a course page shows the course outline staff keep
 * in `courses.modules` (catalogue information, no progress) and a Start Course link that opens the
 * LMS once the learner's LMS enrollment is ready. TST keeps no learning progress of its own.
 *
 * Access to a course follows its enrollment: active → open, completed → read-only,
 * pending / suspended / cancelled → locked.
 */
final class LearnerPortalService
{
    private const ENROLLMENT_COLUMNS = "SELECT e.id, e.enrollment_code, e.status, e.progress, e.enrolled_at, e.starts_at, e.expected_end_at, e.completed_at,
                   e.suspended_at, e.cancelled_at, e.certificate_code, e.order_item_id, e.intake, e.updated_at,
                   c.id AS course_id, c.code AS course_code, c.title, c.short_title, c.awarding_body, c.cover_tone, c.image_path, c.duration_hours,
                   c.modules, c.certificate AS course_certificate, c.short_description, c.level, c.delivery_mode, c.language,
                   cat.name AS category, COALESCE(ei.name, ci.name) AS instructor, oi.order_id
              FROM enrollments e JOIN courses c ON c.id = e.course_id LEFT JOIN course_categories cat ON cat.id = c.category_id
              LEFT JOIN course_instructors ei ON ei.id = e.instructor_id LEFT JOIN course_instructors ci ON ci.id = c.instructor_id
              LEFT JOIN order_items oi ON oi.id = e.order_item_id";

    /** Which enrollment of a course the portal shows: the current one, else the latest completed, else the latest cancelled. */
    private const PICK = ['active' => 0, 'suspended' => 1, 'pending' => 2, 'completed' => 3, 'cancelled' => 4];

    // ================================================================== identity

    /** The signed-in learner's student record — from the session only. */
    public static function student(Request $request): array
    {
        if (($request->user['role_portal'] ?? '') !== 'student') {
            throw HttpException::forbidden('This is only available to learners.');
        }
        $s = DB::first('SELECT s.*, u.email AS account_email, u.created_at AS account_created_at FROM students s JOIN users u ON u.id = s.user_id
                         WHERE s.user_id = ? AND s.deleted_at IS NULL', [$request->userId()]);
        if (!$s) {
            throw HttpException::notFound('Your learner profile was not found. Please contact TST support.');
        }
        return $s;
    }

    // ================================================================== endpoints

    /** GET /api/learner/dashboard */
    public static function dashboard(Request $request): array
    {
        $s = self::student($request);
        $courses = self::courseList((int) $s['id']);
        $live = array_values(array_filter($courses, static fn ($c) => $c['status'] !== 'cancelled'));
        // Continue learning: an active course ready in the LMS first, else any active, else pending.
        $active = array_values(array_filter($live, static fn ($c) => $c['status'] === 'active'));
        usort($active, static fn ($a, $b) => (int) ($b['lms']['state'] === 'ready') <=> (int) ($a['lms']['state'] === 'ready') ?: strcmp($b['enrolledAt'], $a['enrolledAt']));
        $featured = $active[0] ?? (array_values(array_filter($live, static fn ($c) => $c['status'] === 'pending'))[0] ?? null);
        $state = static fn (string $st) => count(array_filter($active, static fn ($c) => $c['lms']['state'] === $st));
        return [
            'student' => ['name' => $s['full_name'], 'studentId' => $s['student_code']],
            'featured' => $featured,
            'kpis' => [
                'enrolled' => count($live),
                'active' => count(array_filter($live, static fn ($c) => in_array($c['status'], ['active', 'pending', 'suspended'], true))),
                'completed' => count(array_filter($live, static fn ($c) => $c['status'] === 'completed')),
            ],
            'courses' => $live,
            // Where the learner's active courses stand in the external LMS (learning progress lives there).
            'access' => [
                'active' => count($active),
                'ready' => $state('ready') + $state('no_url'),
                'settingUp' => $state('setting_up'),
                'unavailable' => $state('unavailable'),
            ],
            'activity' => self::activityRows($s, 5, 0)['items'],
        ];
    }

    /** GET /api/learner/courses — every course the learner is (or was) enrolled in, except cancelled ones. */
    public static function courses(Request $request): array
    {
        $s = self::student($request);
        return array_values(array_filter(self::courseList((int) $s['id']), static fn ($c) => $c['status'] !== 'cancelled'));
    }

    /** GET /api/learner/courses/{code} — the course page: enrollment, LMS access and the course outline. */
    public static function player(Request $request, string $code): array
    {
        $s = self::student($request);
        return self::playerOf(self::enrollmentFor((int) $s['id'], $code));
    }

    /**
     * GET /api/learner/courses/{code}/launch — the external LMS link for this course, only when the
     * learner's enrollment is open and their LMS enrollment is ready. TST never builds LMS URLs itself.
     */
    public static function launch(Request $request, string $code): array
    {
        $s = self::student($request);
        $e = self::enrollmentFor((int) $s['id'], $code);
        $access = LmsIntegrationService::learnerAccess((int) $e['id'], (string) $e['status'], (int) $e['course_id']);
        if ($access['state'] !== 'ready' || $access['url'] === null) {
            $note = $access['note'] ?? self::lockedNote((string) $e['status']) ?? "This course can't be opened right now.";
            throw new HttpException(409, $note, null, 'lms_not_ready');
        }
        return ['url' => $access['url']];
    }

    /** GET /api/learner/enrollments — every enrollment, with its order and payment. */
    public static function enrollments(Request $request): array
    {
        $s = self::student($request);
        $rows = self::enrollmentRows((int) $s['id']);
        $orders = self::orderMap(array_values(array_unique(array_filter(array_map(static fn ($e) => $e['order_id'] ? (int) $e['order_id'] : null, $rows)))));
        return array_map(static function (array $e) use ($orders) {
            $c = self::course($e);
            $o = $e['order_id'] ? ($orders[(int) $e['order_id']] ?? null) : null;
            $events = [['id' => 'enrolled', 'at' => AuthService::iso($e['enrolled_at']), 'title' => 'Enrolled', 'detail' => $e['title'], 'tone' => 'default']];
            if ($o) {
                $events[] = ['id' => 'order', 'at' => $o['placedAt'], 'title' => "Order {$o['id']} placed", 'detail' => 'PKR ' . number_format($o['total']), 'tone' => 'default'];
                if ($o['transaction']['paidAt']) {
                    $events[] = ['id' => 'paid', 'at' => $o['transaction']['paidAt'], 'title' => 'Payment confirmed', 'detail' => $o['method'], 'tone' => 'success'];
                }
                if ($o['transaction']['refundedAt']) {
                    $events[] = ['id' => 'refunded', 'at' => $o['transaction']['refundedAt'], 'title' => 'Refund issued', 'detail' => 'PKR ' . number_format($o['refunded']), 'tone' => 'warning'];
                }
            }
            if ($e['starts_at'] && in_array($e['status'], ['active', 'suspended', 'completed'], true)) {
                $events[] = ['id' => 'started', 'at' => AuthService::iso($e['starts_at']), 'title' => 'Course access opened', 'detail' => null, 'tone' => 'success'];
            }
            if ($e['suspended_at'] && $e['status'] === 'suspended') {
                $events[] = ['id' => 'suspended', 'at' => AuthService::iso($e['suspended_at']), 'title' => 'Access paused', 'detail' => 'Contact TST to resume your course.', 'tone' => 'warning'];
            }
            if ($e['completed_at']) {
                $events[] = ['id' => 'completed', 'at' => AuthService::iso($e['completed_at']), 'title' => 'Course completed', 'detail' => null, 'tone' => 'success'];
            }
            if ($e['cancelled_at'] && $e['status'] === 'cancelled') {
                $events[] = ['id' => 'cancelled', 'at' => AuthService::iso($e['cancelled_at']), 'title' => 'Enrollment cancelled', 'detail' => null, 'tone' => 'danger'];
            }
            usort($events, static fn ($a, $b) => strcmp((string) $a['at'], (string) $b['at']));
            return [
                'id' => $c['enrollmentId'],
                'courseId' => $c['id'],
                'course' => $c['title'],
                'code' => $c['code'],
                'cover' => $c['cover'],
                'imageUrl' => $c['imageUrl'],
                'awardingBody' => $c['awardingBody'],
                'status' => (string) $e['status'],
                'modules' => $c['modules'],
                'enrolledAt' => $c['enrolledAt'],
                'startsAt' => $c['startsAt'],
                'completedAt' => $c['completedAt'],
                'certificate' => $c['certificate'],
                'access' => $c['access'],
                'accessNote' => $c['accessNote'],
                'lms' => $c['lms'],
                'order' => $o ? ['id' => $o['id'], 'placedAt' => $o['placedAt'], 'fee' => $o['fee'], 'discount' => $o['discount'], 'discountLabel' => $o['discountLabel'], 'total' => $o['total']] : null,
                'payment' => $o ? [
                    'status' => match ($o['status']) { 'refunded' => 'refunded', 'paid' => 'paid', 'cancelled' => 'cancelled', default => 'awaiting' },
                    'method' => $o['method'], 'reference' => $o['transaction']['id'], 'paidAt' => $o['transaction']['paidAt'], 'refundedAt' => $o['transaction']['refundedAt'],
                ] : null,
                'activity' => $events,
            ];
        }, $rows);
    }

    /** GET /api/learner/orders — the learner's own orders, newest first. */
    public static function orders(Request $request): array
    {
        $s = self::student($request);
        $ids = array_map('intval', array_column(DB::all('SELECT id FROM orders WHERE student_id = ? ORDER BY placed_at DESC, id DESC', [(int) $s['id']]), 'id'));
        return array_values(self::orderMap($ids));
    }

    /** GET /api/learner/certificates — requires provider-confirmed certificate evidence. */
    public static function certificates(Request $request): array
    {
        self::student($request);
        // The current provider interface has no certificate operation. Keep historical local
        // records intact, but never promote them to provider-confirmed learning credentials.
        // Replace this gate only when a documented adapter can return authoritative evidence.
        throw new HttpException(503, 'Certificate status is unavailable until it can be verified by the LMS.', null, 'lms_certificates_unavailable');
    }

    /**
     * GET /api/learner/referral — how the signed-in learner joined: the affiliate partner whose
     * link or code they used (name, partner code, how, when), or null. Only their own attribution;
     * rejected ones (e.g. self-referrals) are not shown. Learners have no referral codes of their
     * own and earn no points for referrals — referrals reward affiliate partners only.
     */
    public static function referral(Request $request): array
    {
        $s = self::student($request);
        $r = DB::first(
            "SELECT r.source, r.registered_at, a.partner_code, u.full_name AS partner_name
               FROM referrals r JOIN affiliates a ON a.id = r.affiliate_id JOIN users u ON u.id = a.user_id
              WHERE r.student_id = ? AND r.registered_at IS NOT NULL AND r.status IN ('registered', 'qualified', 'converted', 'expired')
              ORDER BY r.status IN ('registered', 'qualified', 'converted') DESC, r.registered_at DESC, r.id DESC
              LIMIT 1",
            [(int) $s['id']],
        );
        return [
            'referredBy' => $r ? [
                'partner' => $r['partner_name'],
                'code' => $r['partner_code'],
                'source' => $r['source'],
                'sourceLabel' => match ($r['source']) { 'code' => 'Referral code', 'manual' => 'Added by TST', default => 'Referral link' },
                'joinedAt' => AuthService::iso($r['registered_at']),
            ] : null,
        ];
    }

    /** GET /api/learner/activity?page=&pageSize= — the learner's own activity, in learner-safe wording. */
    public static function activity(Request $request): array
    {
        $s = self::student($request);
        $size = (int) ($request->query('pageSize') ?? 20);
        $size = in_array($size, [5, 10, 20, 50], true) ? $size : 20;
        $page = max(1, (int) ($request->query('page') ?? 1));
        return self::activityRows($s, $size, ($page - 1) * $size) + ['page' => $page, 'pageSize' => $size];
    }

    // ================================================================== courses

    /** @return list<array<string, mixed>> */
    private static function enrollmentRows(int $studentId): array
    {
        return DB::all(self::ENROLLMENT_COLUMNS . ' WHERE e.student_id = ? ORDER BY e.enrolled_at DESC, e.id DESC', [$studentId]);
    }

    /** @return list<array<string, mixed>> one per course, the enrollment the portal shows for it */
    private static function courseList(int $studentId): array
    {
        $byCourse = [];
        foreach (self::enrollmentRows($studentId) as $e) {
            $cid = (int) $e['course_id'];
            if (!isset($byCourse[$cid]) || self::PICK[$e['status']] < self::PICK[$byCourse[$cid]['status']]) {
                $byCourse[$cid] = $e;
            }
        }
        return array_values(array_map(self::course(...), $byCourse));
    }

    /**
     * The learner's enrollment for a course code (404 when they have none — someone else's or an
     * unrelated course looks exactly the same as a course that doesn't exist).
     * @return array<string, mixed>
     */
    private static function enrollmentFor(int $studentId, string $code): array
    {
        $rows = preg_match('/^[a-z0-9][a-z0-9-]{0,29}$/i', $code)
            ? DB::all(self::ENROLLMENT_COLUMNS . ' WHERE e.student_id = ? AND c.code = ? ORDER BY e.enrolled_at DESC, e.id DESC', [$studentId, $code])
            : [];
        if (!$rows) {
            throw HttpException::notFound('Course not found.');
        }
        usort($rows, static fn ($a, $b) => self::PICK[$a['status']] <=> self::PICK[$b['status']]);
        return $rows[0];
    }

    /** courses.modules → [{no, title, hours, topics}] (the catalogue outline staff keep; empty when there is none). */
    private static function modules(?string $json): array
    {
        $list = json_decode((string) $json, true);
        if (!is_array($list)) {
            return [];
        }
        $out = [];
        foreach (array_values($list) as $i => $m) {
            if (is_array($m) && is_string($m['title'] ?? null) && trim($m['title']) !== '') {
                $out[] = ['no' => $i + 1, 'title' => trim($m['title']), 'hours' => max(0, (int) ($m['durationHours'] ?? 0)), 'topics' => max(0, (int) ($m['topicsCount'] ?? 0))];
            }
        }
        return $out;
    }

    private static function coverLabel(array $e): string
    {
        return (string) ($e['short_title'] ?: strtoupper((string) $e['course_code']));
    }

    /** One enrollment → the learner's course card. Learning progress lives in the LMS; `progress` is the staff-recorded value. */
    private static function course(array $e): array
    {
        $modules = self::modules($e['modules']);
        $status = (string) $e['status'];
        $hours = $e['duration_hours'] !== null ? (int) $e['duration_hours'] : (array_sum(array_column($modules, 'hours')) ?: null);
        $offered = (bool) (int) $e['course_certificate'];
        $lms = LmsIntegrationService::learnerAccess((int) $e['id'], $status, (int) $e['course_id']);
        return [
            'id' => $e['course_code'],
            'enrollmentId' => $e['enrollment_code'],
            'title' => $e['title'],
            'code' => self::coverLabel($e),
            'awardingBody' => $e['awarding_body'] ?: 'TST Partner',
            'category' => $e['category'] ?? 'General',
            'instructor' => $e['instructor'],
            'cover' => $e['cover_tone'] ?: 'blue',
            'imageUrl' => CourseService::imageUrl($e['image_path']),
            'status' => $status,
            // No 'progress': the stored percentage is staff-recorded, not LMS learning progress.
            'modules' => count($modules),
            'hours' => $hours,
            'enrolledAt' => AuthService::iso($e['enrolled_at']),
            'startsAt' => AuthService::iso($e['starts_at']),
            'expectedEndAt' => AuthService::iso($e['expected_end_at']),
            'completedAt' => AuthService::iso($e['completed_at']),
            // Issuance belongs to the LMS (no documented contract yet): only whether the course
            // offers a certificate is TST catalogue data. A local certificate number is never shown.
            'certificate' => ['offered' => $offered],
            'access' => match ($status) { 'active' => 'open', 'completed' => 'read_only', default => 'locked' },
            'accessNote' => self::lockedNote($status),
            // External LMS access (the link itself only comes from /launch).
            'lms' => ['state' => $lms['state'], 'note' => $lms['note']],
        ];
    }

    private static function lockedNote(string $status): ?string
    {
        return match ($status) {
            'pending' => 'Your enrollment is pending — the course opens once it is activated (usually when your payment is confirmed).',
            'suspended' => 'Your access to this course is paused. Contact TST support to resume it.',
            'cancelled' => 'This enrollment was cancelled, so the course is no longer available.',
            default => null,
        };
    }

    /** The course page: the card, the catalogue outline (no progress — that's in the LMS) and course facts. */
    private static function playerOf(array $e): array
    {
        return [
            'course' => self::course($e),
            'outline' => self::modules($e['modules']),
            'about' => [
                'description' => (string) ($e['short_description'] ?? ''),
                'level' => str_replace('_', ' ', (string) $e['level']),
                'deliveryMode' => str_replace('_', ' ', (string) $e['delivery_mode']),
                'language' => (string) $e['language'],
                'intake' => $e['intake'],
            ],
        ];
    }

    // ================================================================== orders

    /**
     * Orders by id (the caller passes only the learner's own ids), with the latest payment and refunds —
     * three queries for any number of orders.
     * @param list<int> $ids
     * @return array<int, array<string, mixed>>
     */
    private static function orderMap(array $ids): array
    {
        if (!$ids) {
            return [];
        }
        $b = new SqlParams();
        $orders = DB::all('SELECT o.* FROM orders o WHERE o.id IN ' . $b->in($ids) . ' ORDER BY o.placed_at DESC, o.id DESC', $b->all());
        $ib = new SqlParams();
        $items = [];
        foreach (DB::all("SELECT oi.order_id, c.code, c.title, c.short_title, c.awarding_body, c.cover_tone, c.image_path, e.enrollment_code, e.status AS enrollment_status
                            FROM order_items oi JOIN courses c ON c.id = oi.course_id LEFT JOIN enrollments e ON e.order_item_id = oi.id
                           WHERE oi.order_id IN " . $ib->in($ids) . ' ORDER BY oi.id', $ib->all()) as $r) {
            $items[(int) $r['order_id']][] = $r;
        }
        $pb = new SqlParams();
        $pays = [];
        foreach (DB::all('SELECT order_id, type, transaction_ref, gateway_ref, method, amount, status, paid_at, created_at FROM payments WHERE order_id IN ' . $pb->in($ids) . ' ORDER BY id', $pb->all()) as $p) {
            $pays[(int) $p['order_id']][] = $p;
        }
        $out = [];
        foreach ($orders as $o) {
            $oid = (int) $o['id'];
            $first = $items[$oid][0] ?? null;
            $list = $pays[$oid] ?? [];
            $payments = array_values(array_filter($list, static fn ($p) => $p['type'] === 'payment'));
            $refunds = array_values(array_filter($list, static fn ($p) => $p['type'] === 'refund' && $p['status'] === 'paid'));
            $paid = array_values(array_filter($payments, static fn ($p) => in_array($p['status'], ['paid', 'partially_refunded', 'refunded'], true)));
            $latest = $paid ? end($paid) : ($payments ? end($payments) : null);
            $lastRefund = $refunds ? end($refunds) : null;
            $status = match (true) {
                $o['status'] === 'cancelled' => 'cancelled',
                $o['payment_status'] === 'refunded' => 'refunded',
                in_array($o['payment_status'], ['paid', 'partially_refunded'], true) => 'paid',
                default => 'pending',
            };
            $method = $latest ? (OrderService::METHODS[$latest['method']] ?? (string) $latest['method']) : ($o['payment_method'] ? (OrderService::METHODS[$o['payment_method']] ?? '') : '');
            $count = count($items[$oid] ?? []);
            $out[$oid] = [
                'id' => $o['order_number'],
                'placedAt' => AuthService::iso($o['placed_at']),
                'course' => $first ? $first['title'] . ($count > 1 ? ' +' . ($count - 1) . ' more' : '') : 'Course order',
                'courseId' => $first['code'] ?? null,
                'code' => $first ? (string) ($first['short_title'] ?: strtoupper((string) $first['code'])) : 'TST',
                'cover' => $first['cover_tone'] ?? 'blue',
                'imageUrl' => $first ? CourseService::imageUrl($first['image_path']) : null,
                'awardingBody' => $first ? ($first['awarding_body'] ?: 'TST Partner') : 'TST Partner',
                'enrollmentId' => $first['enrollment_code'] ?? null,
                'enrollmentStatus' => $first['enrollment_status'] ?? null,
                'items' => $count,
                'fee' => Money::out($o['subtotal']),
                'discount' => Money::out($o['discount']),
                'discountLabel' => $o['coupon_code'] ? "Coupon {$o['coupon_code']}" : null,
                'total' => Money::out($o['total']),
                'paid' => Money::out($o['amount_paid']),
                'refunded' => Money::out($o['amount_refunded']),
                'status' => $status,
                'paymentStatus' => $o['payment_status'],
                'method' => $method,
                'transaction' => [
                    'id' => $latest['transaction_ref'] ?? null,
                    'gateway' => $method,
                    'reference' => $latest['gateway_ref'] ?? null,
                    'paidAt' => $latest && $latest['paid_at'] && $latest['status'] !== 'pending' && $latest['status'] !== 'failed' ? AuthService::iso($latest['paid_at']) : null,
                    'refundedAt' => $lastRefund ? AuthService::iso($lastRefund['paid_at'] ?? $lastRefund['created_at']) : null,
                    'refundId' => $lastRefund['transaction_ref'] ?? null,
                ],
                'cancelledAt' => AuthService::iso($o['cancelled_at']),
                // Learner-facing wording only — staff reasons and notes are never shown.
                'note' => match ($status) {
                    'pending' => $payments && end($payments)['status'] === 'pending'
                        ? 'Your payment is being verified. This usually takes up to 1 working day.'
                        : 'Waiting for your payment.',
                    'refunded' => 'Refunded in full.',
                    'cancelled' => Money::isPositive(Money::of($o['amount_paid'])) ? 'This order was cancelled.' : 'This order was cancelled. No money was taken.',
                    default => $o['payment_status'] === 'partially_refunded' ? 'Part of this payment was refunded.' : null,
                },
            ];
        }
        return $out;
    }

    // ================================================================== activity

    /**
     * The learner's activity from the audit trail: what they did themselves, plus what happened to
     * their own enrollments and orders. Titles and details are built here from the action and
     * public record numbers — staff names, reasons, notes, IPs and raw descriptions never leave.
     */
    public static function activityRows(array $s, int $limit, int $offset): array
    {
        $uid = (int) $s['user_id'];
        $sid = (int) $s['id'];
        $own = ['auth.login', 'auth.registered', 'auth.password_changed', 'auth.password_change_forced', 'students.profile_updated',
            'loyalty.redemption_requested', 'loyalty.redemption_cancelled'];
        // Staff-recorded progress is not LMS learning progress, so it never appears in the learner's feed.
        $enr = ['enrollments.created', 'enrollments.activated', 'enrollments.suspended', 'enrollments.completed', 'enrollments.cancelled'];
        $ord = ['orders.created', 'orders.payment_status_changed', 'orders.refunded', 'orders.cancelled', 'payments.failed'];
        $b = new SqlParams();
        $where = '((l.user_id = ' . $b->add($uid) . ' AND l.action IN ' . $b->in($own) . ')
                 OR (l.target_type = \'enrollment\' AND l.action IN ' . $b->in($enr) . ' AND l.target_id IN (SELECT id FROM enrollments WHERE student_id = ' . $b->add($sid) . '))
                 OR (l.target_type = \'order\' AND l.action IN ' . $b->in($ord) . ' AND l.target_id IN (SELECT id FROM orders WHERE student_id = ' . $b->add($sid) . ')))';
        $total = (int) DB::value("SELECT COUNT(*) FROM user_activity_logs l WHERE {$where}", $b->all());
        $rows = DB::all("SELECT l.id, l.user_id, l.action, l.target_type, l.target_id, l.metadata, l.created_at, l.user_agent FROM user_activity_logs l
                          WHERE {$where} ORDER BY l.created_at DESC, l.id DESC LIMIT {$limit} OFFSET {$offset}", $b->all());

        // Public labels for the page's records — one query per kind.
        $eids = $oids = [];
        foreach ($rows as $r) {
            if ($r['target_type'] === 'enrollment') {
                $eids[] = (int) $r['target_id'];
            } elseif ($r['target_type'] === 'order') {
                $oids[] = (int) $r['target_id'];
            }
        }
        $courses = [];
        if ($eids) {
            $eb = new SqlParams();
            foreach (DB::all('SELECT e.id, e.enrollment_code, e.certificate_code, c.title, c.code FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE e.id IN ' . $eb->in(array_values(array_unique($eids))), $eb->all()) as $r) {
                $courses[(int) $r['id']] = $r;
            }
        }
        $orders = [];
        if ($oids) {
            $ob = new SqlParams();
            foreach (DB::all('SELECT id, order_number FROM orders WHERE id IN ' . $ob->in(array_values(array_unique($oids))), $ob->all()) as $r) {
                $orders[(int) $r['id']] = (string) $r['order_number'];
            }
        }
        $items = [];
        foreach ($rows as $r) {
            $m = json_decode((string) ($r['metadata'] ?? ''), true) ?: [];
            $e = $r['target_type'] === 'enrollment' ? ($courses[(int) $r['target_id']] ?? null) : null;
            $order = $r['target_type'] === 'order' ? ($orders[(int) $r['target_id']] ?? '') : '';
            $course = $e['title'] ?? 'your course';
            $pkr = static fn ($v) => 'PKR ' . number_format((float) $v);
            [$kind, $title, $detail] = match ($r['action']) {
                'auth.login' => ['account', 'Signed in', self::device((string) $r['user_agent'])],
                'auth.registered' => ['account', 'Created your account', 'Welcome to TST'],
                'auth.password_changed', 'auth.password_change_forced' => ['account', 'Changed your password', 'Your account is secured with the new password'],
                'students.profile_updated' => ['profile', 'Updated your profile', 'Contact details'],
                'loyalty.redemption_requested' => ['loyalty', 'Requested a reward', (string) ($m['reward'] ?? 'Loyalty reward')],
                'loyalty.redemption_cancelled' => ['loyalty', 'Cancelled a reward request', (string) ($m['reward'] ?? 'Loyalty reward')],
                'enrollments.created' => ['enrolled', 'Enrolled in a course', $course],
                'enrollments.activated' => ['activated', ($m['from'] ?? '') === 'suspended' ? 'Course access resumed' : 'Course access opened', $course],
                'enrollments.suspended' => ['suspended', 'Course access paused', $course],
                // Commercial completion by TST; a local certificate number is not LMS issuance.
                'enrollments.completed' => ['certificate', 'Completed a course', $course],
                'enrollments.cancelled' => ['cancelled', 'Enrollment cancelled', $course],
                'orders.created' => ['order', 'Order placed', $order . (isset($m['total']) ? ' · ' . $pkr($m['total']) : '')],
                'orders.payment_status_changed' => ($m['to'] ?? '') === 'paid'
                    ? ['payment', 'Payment confirmed', $order]
                    : ['payment', 'Payment updated', $order . ' · ' . ucfirst(str_replace('_', ' ', (string) ($m['to'] ?? '')))],
                'orders.refunded' => ['refund', 'Refund issued', $order . (isset($m['amount']) ? ' · ' . $pkr($m['amount']) : '')],
                'orders.cancelled' => ['cancelled', 'Order cancelled', $order],
                default => ['payment', 'Payment not received', $order],
            };
            $items[] = ['id' => sprintf('ACT-%06d', (int) $r['id']), 'kind' => $kind, 'title' => $title, 'detail' => trim($detail, ' ·'), 'at' => AuthService::iso((string) $r['created_at'])];
        }
        return ['items' => $items, 'total' => $total, 'totalPages' => max(1, (int) ceil($total / max(1, $limit)))];
    }

    /** "Chrome on Windows" from a user agent (never the IP). */
    public static function device(string $ua): string
    {
        $browser = preg_match('/(Edg|OPR|Chrome|Firefox|Safari)\//', $ua, $m) ? ['Edg' => 'Edge', 'OPR' => 'Opera'][$m[1]] ?? $m[1] : 'Browser';
        $os = match (true) {
            str_contains($ua, 'Android') => 'Android', str_contains($ua, 'iPhone') || str_contains($ua, 'iPad') => 'iOS',
            str_contains($ua, 'Windows') => 'Windows', str_contains($ua, 'Mac OS') => 'Mac', str_contains($ua, 'Linux') => 'Linux', default => '',
        };
        return $os !== '' ? "{$browser} on {$os}" : $browser;
    }
}
