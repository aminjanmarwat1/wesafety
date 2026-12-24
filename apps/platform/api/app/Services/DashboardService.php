<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Compare;
use App\Helpers\Dates;
use App\Helpers\Period;
use App\Helpers\SqlParams;
use App\Middleware\PermissionMiddleware;

/**
 * Dashboard widgets from live data (read-only). Each widget is filled only when the user may see
 * the module behind it (students.view, orders.view, …); otherwise it comes back empty. Support
 * tickets are not tracked by the platform, so the dashboard has no ticket figures.
 */
final class DashboardService
{
    private const RANGES = ['today', '7d', '30d', 'custom'];

    /** GET /api/analytics/dashboard?range=today|7d|30d|custom&from&to — the Admin dashboard. */
    public static function admin(Request $request): array
    {
        self::staffOnly($request);
        $range = (string) ($request->query('range') ?? '7d');
        if (!in_array($range, self::RANGES, true)) {
            throw HttpException::validation(['range' => 'Choose today, 7 days, 30 days or a custom range.']);
        }
        $period = Period::resolve($range, $request->query('from'), $request->query('to'), '7d', 'range');
        $prev = $period->previous();
        $can = static fn (string $p) => PermissionMiddleware::allows($request, $p);
        $students = $can('students.view');
        $orders = $can('orders.view');
        $enrollments = $can('enrollments.view');
        $courses = $can('courses.view');
        $affiliates = $can('affiliates.view');

        $kpi = static fn (string|int|float $value, string|int|float|null $previous, string $hint, bool $withChange = true) => [
            'value' => is_string($value) ? round((float) $value, 2) : $value,
            'change' => $withChange && $previous !== null ? Compare::of($value, $previous)['change'] : null,
            'hint' => $hint,
        ];
        $none = ['value' => 0, 'change' => null, 'hint' => 'No access'];
        $count = static function (string $sql, array $params = []): int {
            return (int) DB::value($sql, $params);
        };
        $inPeriod = static function (Period $p, string $from, string $col, string $where = '1 = 1') use ($count): int {
            $b = new SqlParams();
            return $count("SELECT COUNT(*) FROM {$from} WHERE {$where} AND " . $p->sql($col, $b), $b->all());
        };

        $today = Period::resolve('today');
        $yesterday = Period::resolve('yesterday');
        $tasks = self::tasks($request);
        $high = count(array_filter($tasks['items'], static fn ($t) => $t['priority'] === 'high'));
        $staleEnrollments = $enrollments ? $count("SELECT COUNT(*) FROM enrollments WHERE status = 'pending' AND created_at < ?", [gmdate('Y-m-d H:i:s', time() - 48 * 3600)]) : 0;

        $totalStudents = $students ? $count('SELECT COUNT(*) FROM students WHERE deleted_at IS NULL') : 0;
        $studentsAtStart = $students && !$period->isAll() ? $count('SELECT COUNT(*) FROM students WHERE deleted_at IS NULL AND created_at < ?', [(string) $period->startUtc()]) : null;
        $active = static function (Period $p) use ($count): int {
            $b = new SqlParams();
            return $count('SELECT COUNT(DISTINCT us.user_id) FROM user_sessions us JOIN students s ON s.user_id = us.user_id WHERE s.deleted_at IS NULL AND ' . $p->sql('us.created_at', $b), $b->all());
        };
        $newStudents = static fn (Period $p) => $inPeriod($p, 'students', 'created_at', 'deleted_at IS NULL');
        $ctx = ReportContext::unfiltered($request);
        $conversions = static fn (Period $p) => ReportService::cashTotals($ctx, $p, ['affiliate' => true])['orders'];

        return [
            'rangeLabel' => match ($range) { 'today' => 'Today', '7d' => 'Last 7 days', '30d' => 'Last 30 days', default => $period->label() },
            'period' => $period->toArray(),
            'generatedAt' => gmdate('Y-m-d\TH:i:s\Z'),
            'kpis' => [
                'totalStudents' => $students ? $kpi($totalStudents, $studentsAtStart, 'All registered learners') : $none,
                'activeStudents' => $students ? $kpi($active($period), $prev ? $active($prev) : null, 'Signed in during this period') : $none,
                'newStudents' => $students ? $kpi($newStudents($period), $prev ? $newStudents($prev) : null, 'Registrations this period') : $none,
                'activeCourses' => $courses ? $kpi($count("SELECT COUNT(*) FROM courses WHERE status = 'active'"), null,
                    $count("SELECT COUNT(*) FROM courses WHERE status = 'draft'") . ' in draft', false) : $none,
                'ordersToday' => $orders ? $kpi($inPeriod($today, 'orders', 'placed_at'), $inPeriod($yesterday, 'orders', 'placed_at'), 'Placed since midnight (vs yesterday)') : $none,
                'pendingEnrollments' => $enrollments ? $kpi($count("SELECT COUNT(*) FROM enrollments WHERE status = 'pending'"), null, "{$staleEnrollments} waiting over 48h", false) : $none,
                'affiliateConversions' => $affiliates && $orders ? $kpi($conversions($period), $prev ? $conversions($prev) : null, 'Referred orders that were paid') : $none,
                'pendingTasks' => ['value' => $tasks['total'], 'change' => null, 'hint' => "{$high} high priority"],
            ],
            'trend' => self::trend($request, $period, $range === 'today', compact('students', 'orders', 'enrollments', 'affiliates')),
            'recentOrders' => $orders ? self::recentOrders(6) : [],
            'recentEnrollments' => $enrollments ? self::recentEnrollments(6) : [],
            'recentActivity' => $students ? self::studentActivity(6) : [],
            'topCourses' => $courses && $orders ? self::topCourses($ctx, $period, 5) : [],
            'topAffiliates' => $affiliates && $orders ? self::topAffiliates($ctx, $period, 5) : [],
            'pendingTasks' => $tasks['items'],
            'today' => [
                'registrations' => $students ? $newStudents($today) : 0,
                'orders' => $orders ? $inPeriod($today, 'orders', 'placed_at') : 0,
                'revenue' => $orders ? round((float) ReportService::cashTotals($ctx, $today)['net'], 2) : 0,
                'enrollmentsApproved' => $enrollments ? $inPeriod($today, 'user_activity_logs', 'created_at', "action = 'enrollments.activated'") : 0,
                'paymentsToVerify' => $orders ? $count("SELECT COUNT(*) FROM payments WHERE type = 'payment' AND status = 'pending'") : 0,
                'refunds' => $orders ? $inPeriod($today, 'payments', 'paid_at', "type = 'refund' AND status = 'paid'") : 0,
            ],
        ];
    }

    /** GET /api/analytics/overview — the Super Admin dashboard's overview widgets (last 30 days). */
    public static function overview(Request $request): array
    {
        if (!PermissionMiddleware::allows($request, 'reports.view')) {
            throw HttpException::forbidden("You don't have permission to view analytics.");
        }
        self::staffOnly($request);
        $ctx = ReportContext::unfiltered($request);
        $period = Period::resolve('30d');
        $prev = $period->previous() ?? $period; // 30 days always has a previous period
        $cur = ReportService::cashTotals($ctx, $period);
        $before = ReportService::cashTotals($ctx, $prev);
        $placed = static function (Period $p): int {
            $b = new SqlParams();
            return (int) DB::value('SELECT COUNT(*) FROM orders o WHERE ' . $p->sql('o.placed_at', $b), $b->all());
        };
        $month = Period::resolve('month');
        $b = new SqlParams();
        $newAffiliates = (int) DB::value('SELECT COUNT(*) FROM affiliates WHERE ' . $month->sql('approved_at', $b), $b->all());

        // Revenue trend: the last 12 months, net cash, commission earned and orders placed.
        $year = Period::between(Dates::monthStart(Dates::today(), -11), Dates::today());
        $buckets = $year->buckets('month');
        $net = Period::fill(array_map(static fn ($r) => $r['net'], ReportService::cash($ctx, $year, Period::daySql('p.paid_at'))), $buckets);
        $b = new SqlParams();
        $com = Period::fill(ReportService::pairs('SELECT ' . Period::daySql('c.earned_at') . ' AS k, SUM(' . ReportService::LIVE . ') AS v FROM commissions c WHERE ' . $year->sql('c.earned_at', $b) . ' GROUP BY k', $b), $buckets);
        $b = new SqlParams();
        $ord = Period::fill(ReportService::pairs('SELECT ' . Period::daySql('o.placed_at') . ' AS k, COUNT(*) AS v FROM orders o WHERE ' . $year->sql('o.placed_at', $b) . ' GROUP BY k', $b), $buckets, 0);
        $series = [];
        foreach ($buckets as $i => $bk) {
            $series[] = ['month' => $bk['label'], 'revenue' => round((float) $net[$i], 2), 'commission' => round((float) $com[$i], 2), 'orders' => (int) $ord[$i]];
        }

        // Channel mix: share of net revenue in the period (each order counted once).
        $byChannel = ReportService::cash($ctx, $period, ReportService::CHANNEL_SQL);
        $mix = [];
        foreach (ReportService::CHANNEL_LABEL as $k => $label) {
            $v = $byChannel[$k]['net'] ?? '0';
            if (bccomp($v, '0', 2) > 0) {
                $mix[] = ['name' => $label, 'value' => Compare::pct($v, $cur['net']), 'amount' => round((float) $v, 2)];
            }
        }

        $recent = DB::all(
            "SELECT o.order_number, o.total, o.status, o.payment_status, s.full_name,
                    (SELECT cr.title FROM order_items oi JOIN courses cr ON cr.id = oi.course_id WHERE oi.order_id = o.id ORDER BY oi.id LIMIT 1) AS course,
                    (SELECT COALESCE(SUM(" . ReportService::LIVE . '), 0) FROM commissions c WHERE c.order_id = o.id) AS commission
               FROM orders o JOIN students s ON s.id = o.student_id ORDER BY o.placed_at DESC, o.id DESC LIMIT 6',
        );
        $affiliates = self::topAffiliates($ctx, $period, 4, true);
        $courses = self::topCourses($ctx, $period, 4);
        $activity = DB::all(
            "SELECT l.id, l.description, l.created_at, u.full_name FROM user_activity_logs l JOIN users u ON u.id = l.user_id
              WHERE l.module NOT IN ('auth') ORDER BY l.id DESC LIMIT 6",
        );
        return [
            'period' => $period->toArray(),
            'summary' => [
                'totalRevenue' => round((float) $cur['net'], 2),
                'revenueChange' => Compare::of($cur['net'], $before['net'])['change'],
                'totalOrders' => $placed($period),
                'ordersChange' => Compare::of($placed($period), $placed($prev))['change'],
                'activeAffiliates' => (int) DB::value("SELECT COUNT(*) FROM affiliates WHERE status = 'active'"),
                'affiliatesChange' => $newAffiliates,
            ],
            'revenueSeries' => $series,
            'channelMix' => $mix,
            'recentOrders' => array_map(static fn ($o) => [
                'id' => $o['order_number'], 'student' => $o['full_name'], 'course' => (string) ($o['course'] ?? '—'),
                'amount' => round((float) $o['total'], 2), 'commission' => round((float) $o['commission'], 2), 'status' => $o['status'],
            ], $recent),
            'topAffiliates' => $affiliates,
            'topCourses' => $courses,
            'recentActivity' => array_map(static fn ($l) => [
                'id' => 'log-' . $l['id'], 'actor' => $l['full_name'], 'action' => self::lowerFirst((string) $l['description']), 'time' => self::ago((string) $l['created_at']),
            ], $activity),
        ];
    }

    // ------------------------------------------------------------------ widgets

    private static function staffOnly(Request $request): void
    {
        $portal = $request->user['role_portal'] ?? '';
        if (!in_array($portal, ['super_admin', 'admin', 'staff'], true)) {
            throw HttpException::forbidden('The dashboard is for staff accounts.');
        }
    }

    /** Hourly (today) or bucketed series of the dashboard's charts. */
    private static function trend(Request $request, Period $p, bool $hourly, array $can): array
    {
        $offset = Dates::offsetSeconds();
        $key = static fn (string $col) => $hourly ? "HOUR({$col} + INTERVAL {$offset} SECOND)" : Period::daySql($col);
        $series = static function (string $sql, string $col) use ($p, $key): array {
            $b = new SqlParams();
            $sql = str_replace(['{k}', '{w}'], [$key($col), $p->sql($col, $b)], $sql);
            return ReportService::pairs($sql, $b);
        };
        $ctx = ReportContext::unfiltered($request);
        $data = [
            'registrations' => $can['students'] ? $series('SELECT {k} AS k, COUNT(*) AS v FROM students WHERE deleted_at IS NULL AND {w} GROUP BY k', 'created_at') : [],
            'enrollments' => $can['enrollments'] ? $series('SELECT {k} AS k, COUNT(*) AS v FROM enrollments WHERE {w} GROUP BY k', 'enrolled_at') : [],
            'completions' => $can['enrollments'] ? $series("SELECT {k} AS k, COUNT(*) AS v FROM enrollments WHERE status = 'completed' AND {w} GROUP BY k", 'completed_at') : [],
            'orders' => $can['orders'] ? $series('SELECT {k} AS k, COUNT(*) AS v FROM orders WHERE {w} GROUP BY k', 'placed_at') : [],
            'clicks' => $can['affiliates'] ? $series('SELECT {k} AS k, COUNT(*) AS v FROM referral_clicks WHERE {w} GROUP BY k', 'created_at') : [],
            'signups' => $can['affiliates'] ? $series('SELECT {k} AS k, COUNT(*) AS v FROM referrals WHERE {w} GROUP BY k', 'registered_at') : [],
            'conversions' => $can['affiliates'] ? $series('SELECT {k} AS k, COUNT(*) AS v FROM referrals WHERE {w} GROUP BY k', 'converted_at') : [],
            'revenue' => $can['orders'] ? array_map(static fn ($r) => $r['net'], ReportService::cash($ctx, $p, $key('p.paid_at'))) : [],
        ];
        if ($hourly) {
            $hour = (int) (new \DateTimeImmutable('now', new \DateTimeZone('UTC')))->modify("+{$offset} seconds")->format('G');
            $out = [];
            for ($h = 0; $h <= $hour; $h++) {
                $row = ['label' => sprintf('%02d:00', $h)];
                foreach ($data as $k => $v) {
                    $row[$k] = $k === 'revenue' ? round((float) ($v[(string) $h] ?? 0), 2) : (int) ($v[(string) $h] ?? 0);
                }
                $out[] = $row;
            }
            return $out;
        }
        $buckets = $p->buckets($p->days() > 60 ? 'week' : 'day');
        $filled = [];
        foreach ($data as $k => $v) {
            $filled[$k] = Period::fill($v, $buckets, $k === 'revenue' ? 2 : 0);
        }
        $out = [];
        foreach ($buckets as $i => $bk) {
            $row = ['label' => $bk['label']];
            foreach ($filled as $k => $v) {
                $row[$k] = $k === 'revenue' ? round((float) $v[$i], 2) : (int) $v[$i];
            }
            $out[] = $row;
        }
        return $out;
    }

    private static function recentOrders(int $n): array
    {
        return array_map(static fn ($o) => [
            'id' => $o['order_number'], 'student' => $o['full_name'], 'course' => (string) ($o['course'] ?? '—'),
            'amount' => round((float) $o['total'], 2), 'status' => $o['status'], 'paymentStatus' => $o['payment_status'],
            'minutesAgo' => self::minutes((string) $o['placed_at']),
        ], DB::all(
            "SELECT o.order_number, o.total, o.status, o.payment_status, o.placed_at, s.full_name,
                    (SELECT cr.title FROM order_items oi JOIN courses cr ON cr.id = oi.course_id WHERE oi.order_id = o.id ORDER BY oi.id LIMIT 1) AS course
               FROM orders o JOIN students s ON s.id = o.student_id ORDER BY o.placed_at DESC, o.id DESC LIMIT {$n}",
        ));
    }

    private static function recentEnrollments(int $n): array
    {
        return array_map(static fn ($e) => [
            'id' => $e['enrollment_code'], 'student' => $e['full_name'], 'course' => $e['title'], 'intake' => (string) ($e['intake'] ?? '—'),
            'status' => $e['status'], 'minutesAgo' => self::minutes((string) $e['enrolled_at']),
        ], DB::all(
            "SELECT e.enrollment_code, e.status, e.intake, e.enrolled_at, s.full_name, c.title
               FROM enrollments e JOIN students s ON s.id = e.student_id JOIN courses c ON c.id = e.course_id
              WHERE s.deleted_at IS NULL ORDER BY e.enrolled_at DESC, e.id DESC LIMIT {$n}",
        ));
    }

    /** Registrations, enrollments, payments, completions and sign-ins of students, newest first. */
    private static function studentActivity(int $n): array
    {
        $rows = DB::all(
            "(SELECT 'registration' AS kind, s.full_name AS student, s.created_at AS at, NULL AS detail, NULL AS amount
                FROM students s WHERE s.deleted_at IS NULL ORDER BY s.created_at DESC LIMIT {$n})
             UNION ALL
             (SELECT 'enrollment', s.full_name, e.enrolled_at, c.title, NULL
                FROM enrollments e JOIN students s ON s.id = e.student_id JOIN courses c ON c.id = e.course_id ORDER BY e.enrolled_at DESC LIMIT {$n})
             UNION ALL
             (SELECT 'completion', s.full_name, e.completed_at, c.title, NULL
                FROM enrollments e JOIN students s ON s.id = e.student_id JOIN courses c ON c.id = e.course_id
               WHERE e.status = 'completed' AND e.completed_at IS NOT NULL ORDER BY e.completed_at DESC LIMIT {$n})
             UNION ALL
             (SELECT 'payment', s.full_name, p.paid_at, o.order_number, p.amount
                FROM payments p JOIN orders o ON o.id = p.order_id JOIN students s ON s.id = o.student_id
               WHERE p.type = 'payment' AND p.status IN ('paid', 'partially_refunded', 'refunded') ORDER BY p.paid_at DESC LIMIT {$n})
             UNION ALL
             (SELECT 'login', s.full_name, us.created_at, NULL, NULL
                FROM user_sessions us JOIN students s ON s.user_id = us.user_id ORDER BY us.created_at DESC LIMIT {$n})
             ORDER BY at DESC LIMIT {$n}",
        );
        return array_map(static fn ($r, $i) => [
            'id' => "act-{$i}",
            'student' => $r['student'],
            'kind' => $r['kind'],
            'description' => match ($r['kind']) {
                'registration' => 'registered as a student',
                'enrollment' => "enrolled in {$r['detail']}",
                'completion' => "completed {$r['detail']}",
                'payment' => 'paid PKR ' . number_format((float) $r['amount']) . " for {$r['detail']}",
                default => 'signed in to the learner portal',
            },
            'minutesAgo' => self::minutes((string) $r['at']),
        ], $rows, array_keys($rows));
    }

    private static function topCourses(ReportContext $ctx, Period $p, int $n): array
    {
        $cash = ReportService::cash($ctx, $p, 'ish.course_id', ['byCourse' => true]);
        $b = new SqlParams();
        $enrolled = ReportService::pairs('SELECT course_id AS k, COUNT(*) AS v FROM enrollments WHERE ' . $p->sql('enrolled_at', $b) . ' GROUP BY course_id', $b);
        $ids = array_values(array_unique([...array_map('strval', array_keys($cash)), ...array_map('strval', array_keys($enrolled))]));
        if (!$ids) {
            return [];
        }
        $nb = new SqlParams();
        $meta = [];
        foreach (DB::all('SELECT c.id, c.title, COALESCE(cc.name, \'\') AS category,
                                 (SELECT COALESCE(SUM(e.status = \'completed\'), 0) FROM enrollments e WHERE e.course_id = c.id AND e.status IN (\'completed\', \'cancelled\')) AS done,
                                 (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id AND e.status IN (\'completed\', \'cancelled\')) AS finished
                            FROM courses c LEFT JOIN course_categories cc ON cc.id = c.category_id WHERE c.id IN ' . $nb->in(array_map('intval', $ids)), $nb->all()) as $m) {
            $meta[(string) $m['id']] = $m;
        }
        $rows = [];
        foreach ($ids as $id) {
            if (!isset($meta[$id])) {
                continue;
            }
            $rows[] = [
                'id' => $id, 'title' => $meta[$id]['title'], 'category' => $meta[$id]['category'],
                'enrollments' => (int) ($enrolled[$id] ?? 0), 'revenue' => round((float) ($cash[$id]['net'] ?? 0), 2),
                'completionRate' => (int) round(Compare::pct((int) $meta[$id]['done'], (int) $meta[$id]['finished'])),
            ];
        }
        usort($rows, static fn ($a, $b) => [$b['revenue'], $b['enrollments']] <=> [$a['revenue'], $a['enrollments']]);
        return array_slice($rows, 0, $n);
    }

    private static function topAffiliates(ReportContext $ctx, Period $p, int $n, bool $withCommission = false): array
    {
        $cash = ReportService::cash($ctx, $p, 'o.affiliate_id', ['affiliate' => true]);
        if (!$cash) {
            return [];
        }
        $ids = array_map('intval', array_keys($cash));
        $b = new SqlParams();
        $clicks = ReportService::pairs('SELECT al.affiliate_id AS k, COUNT(*) AS v FROM referral_clicks rc JOIN affiliate_links al ON al.id = rc.affiliate_link_id
                                         WHERE al.affiliate_id IN ' . $b->in($ids) . ' AND ' . $p->sql('rc.created_at', $b) . ' GROUP BY al.affiliate_id', $b);
        $b = new SqlParams();
        $commission = $withCommission ? ReportService::pairs("SELECT c.affiliate_id AS k, SUM(" . ReportService::LIVE . ") AS v FROM commissions c
                                         WHERE c.source_type = 'affiliate' AND c.affiliate_id IN " . $b->in($ids) . ' AND ' . $p->sql('c.earned_at', $b) . ' GROUP BY c.affiliate_id', $b) : [];
        $nb = new SqlParams();
        $rows = [];
        foreach (DB::all('SELECT a.id, a.partner_code, a.tier, u.full_name FROM affiliates a JOIN users u ON u.id = a.user_id WHERE a.id IN ' . $nb->in($ids), $nb->all()) as $a) {
            $id = (string) $a['id'];
            $row = [
                'id' => AffiliateService::number((int) $id), 'name' => $a['full_name'], 'code' => $a['partner_code'], 'tier' => (string) ($a['tier'] ?? ''),
                'conversions' => $cash[$id]['orders'], 'conversionRate' => Compare::pct($cash[$id]['orders'], (int) ($clicks[$id] ?? 0)),
                'revenue' => round((float) $cash[$id]['net'], 2),
            ];
            if ($withCommission) {
                $row['commissionEarned'] = round((float) ($commission[$id] ?? 0), 2);
            }
            $rows[] = $row;
        }
        usort($rows, static fn ($a, $b) => [$b['conversions'], $b['revenue']] <=> [$a['conversions'], $a['revenue']]);
        return array_slice($rows, 0, $n);
    }

    /**
     * Work waiting on staff, from the real queues: pending enrollments, payments to verify,
     * affiliate applications and payout requests (each only with that module's permission).
     * @return array{total: int, items: list<array<string, mixed>>}
     */
    private static function tasks(Request $request): array
    {
        $can = static fn (string $p) => PermissionMiddleware::allows($request, $p);
        $stale = gmdate('Y-m-d H:i:s', time() - 48 * 3600);
        $items = [];
        $total = 0;
        $wait = static function (string $at): string {
            $m = self::minutes($at);
            return $m < 60 ? 'Waiting under an hour' : ($m < 1440 ? 'Waiting ' . intdiv($m, 60) . 'h' : 'Waiting ' . intdiv($m, 1440) . 'd');
        };
        if ($can('enrollments.view')) {
            $total += (int) DB::value("SELECT COUNT(*) FROM enrollments WHERE status = 'pending'");
            foreach (DB::all("SELECT e.enrollment_code, e.created_at, s.full_name, c.title FROM enrollments e JOIN students s ON s.id = e.student_id JOIN courses c ON c.id = e.course_id
                               WHERE e.status = 'pending' ORDER BY e.created_at LIMIT 4") as $e) {
                $items[] = ['id' => "enr-{$e['enrollment_code']}", 'title' => 'Approve enrollment', 'detail' => "{$e['full_name']} · {$e['title']}", 'type' => 'enrollment',
                    'priority' => $e['created_at'] < $stale ? 'high' : 'medium', 'dueLabel' => $wait((string) $e['created_at']), 'link' => ['to' => 'enrollment', 'id' => $e['enrollment_code']], 'at' => $e['created_at']];
            }
        }
        if ($can('orders.view')) {
            $total += (int) DB::value("SELECT COUNT(*) FROM payments WHERE type = 'payment' AND status = 'pending'");
            foreach (DB::all("SELECT p.transaction_ref, p.amount, p.created_at, o.order_number, s.full_name FROM payments p JOIN orders o ON o.id = p.order_id JOIN students s ON s.id = o.student_id
                               WHERE p.type = 'payment' AND p.status = 'pending' ORDER BY p.created_at LIMIT 3") as $p) {
                $items[] = ['id' => "pay-{$p['transaction_ref']}", 'title' => 'Verify payment', 'detail' => "{$p['order_number']} · {$p['full_name']} · PKR " . number_format((float) $p['amount']),
                    'type' => 'payment', 'priority' => $p['created_at'] < $stale ? 'high' : 'medium', 'dueLabel' => $wait((string) $p['created_at']), 'link' => ['to' => 'order', 'id' => $p['order_number']], 'at' => $p['created_at']];
            }
        }
        if ($can('affiliates.view')) {
            $total += (int) DB::value("SELECT COUNT(*) FROM affiliates WHERE status = 'pending'");
            foreach (DB::all("SELECT a.id, a.created_at, u.full_name FROM affiliates a JOIN users u ON u.id = a.user_id WHERE a.status = 'pending' ORDER BY a.created_at LIMIT 2") as $a) {
                $items[] = ['id' => 'aff-' . $a['id'], 'title' => 'Review affiliate application', 'detail' => $a['full_name'], 'type' => 'affiliate',
                    'priority' => 'low', 'dueLabel' => $wait((string) $a['created_at']), 'link' => ['to' => 'affiliate', 'id' => AffiliateService::number((int) $a['id'])], 'at' => $a['created_at']];
            }
        }
        if ($can('payouts.view')) {
            $total += (int) DB::value("SELECT COUNT(*) FROM payout_requests WHERE status IN ('pending', 'under_review')");
            foreach (DB::all("SELECT pr.id, pr.amount, pr.requested_at, u.full_name FROM payout_requests pr JOIN users u ON u.id = pr.user_id WHERE pr.status IN ('pending', 'under_review') ORDER BY pr.requested_at LIMIT 2") as $p) {
                $items[] = ['id' => 'po-' . $p['id'], 'title' => 'Review payout request', 'detail' => "{$p['full_name']} · PKR " . number_format((float) $p['amount']), 'type' => 'payout',
                    'priority' => $p['requested_at'] < $stale ? 'high' : 'medium', 'dueLabel' => $wait((string) $p['requested_at']), 'link' => ['to' => 'payout', 'id' => PayoutService::number((int) $p['id'])], 'at' => $p['requested_at']];
            }
        }
        $rank = ['high' => 0, 'medium' => 1, 'low' => 2];
        usort($items, static fn ($a, $b) => [$rank[$a['priority']], $a['at']] <=> [$rank[$b['priority']], $b['at']]);
        return ['total' => $total, 'items' => array_map(static function ($t) {
            unset($t['at']);
            return $t;
        }, array_slice($items, 0, 8))];
    }

    private static function minutes(string $utc): int
    {
        $t = strtotime($utc . ' UTC');
        return $t === false ? 0 : max(0, intdiv(time() - $t, 60));
    }

    private static function ago(string $utc): string
    {
        $m = self::minutes($utc);
        return match (true) {
            $m < 1 => 'Just now',
            $m < 60 => "{$m} min ago",
            $m < 1440 => intdiv($m, 60) . 'h ago',
            default => intdiv($m, 1440) . 'd ago',
        };
    }

    private static function lowerFirst(string $s): string
    {
        // "Approved …" → "approved …", but keep codes and names ("ORD-1001 …", "Sara …" stay).
        return preg_match('/^[A-Z][a-z]+ed\b/', $s) ? mb_strtolower(mb_substr($s, 0, 1)) . mb_substr($s, 1) : $s;
    }
}
