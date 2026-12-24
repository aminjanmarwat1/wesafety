<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Config;
use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Dates;
use App\Helpers\Money;
use App\Helpers\Str;
use App\Helpers\Validator;
use App\Middleware\PermissionMiddleware;
use App\Models\Session;
use App\Models\User;

/**
 * Sales agents for staff (Admin / Super Admin): the roster, an agent's profile with their real
 * pipeline, orders and commissions, the team report and the commission overview — plus the
 * agent profile itself (code, region, rate, targets, payout account).
 *
 * A sales agent is a Team user with the sales_agent role; sales_agent_profiles holds what only
 * agents have. Rates: Admins up to app.sales.admin_max_rate, Super Admins up to max_rate; a
 * change only affects sales recorded afterwards. Targets are monthly rows in sales_targets.
 */
final class SalesAgentService
{
    public const STATUSES = ['active', 'on_leave', 'inactive'];
    private const PERIODS = ['month', 'last_month', '90d', '12m', 'all'];

    private const COLUMNS = "SELECT u.id, u.uuid, u.full_name, u.email, u.phone, u.city, u.status AS user_status, u.created_at, u.deleted_at, u.profile_photo,
                   p.agent_code, p.region, p.commission_rate, p.availability, p.payout_method, p.payout_bank, p.payout_account_title, p.payout_account, p.manager_user_id
              FROM users u JOIN roles r ON r.id = u.role_id JOIN sales_agent_profiles p ON p.user_id = u.id";

    // ------------------------------------------------------------------ profiles

    /** Every sales agent user has a profile row (idempotent). */
    public static function ensureProfile(int $userId): void
    {
        DB::query("INSERT IGNORE INTO sales_agent_profiles (user_id, agent_code, region)
                   SELECT u.id, CONCAT('AGT-', LPAD(u.id, 4, '0')), u.city FROM users u JOIN roles r ON r.id = u.role_id
                    WHERE u.id = ? AND r.slug = 'sales_agent'", [$userId]);
    }

    /** @return int profiles created */
    public static function ensureProfiles(): int
    {
        return DB::query("INSERT IGNORE INTO sales_agent_profiles (user_id, agent_code, region)
                          SELECT u.id, CONCAT('AGT-', LPAD(u.id, 4, '0')), u.city FROM users u JOIN roles r ON r.id = u.role_id
                           WHERE r.slug = 'sales_agent' AND NOT EXISTS (SELECT 1 FROM sales_agent_profiles p WHERE p.user_id = u.id)")->rowCount();
    }

    /** @return array<string, mixed> the agent (404 for an unknown code or a non-agent) */
    private static function find(string $code): array
    {
        self::ensureProfiles();
        $a = DB::first(self::COLUMNS . " WHERE r.slug = 'sales_agent' AND u.deleted_at IS NULL AND p.agent_code = ?", [strtoupper(trim($code))]);
        if (!$a) {
            throw HttpException::notFound('Sales agent not found.');
        }
        return $a;
    }

    /** @return list<array<string, mixed>> */
    private static function all(): array
    {
        self::ensureProfiles();
        return DB::all(self::COLUMNS . " WHERE r.slug = 'sales_agent' AND u.deleted_at IS NULL ORDER BY u.full_name");
    }

    private static function status(array $a): string
    {
        if ($a['user_status'] !== 'active') {
            return 'inactive';
        }
        return $a['availability'] === 'on_leave' ? 'on_leave' : 'active';
    }

    // ------------------------------------------------------------------ periods and metrics

    /** @return array{0: string, 1: string} UTC [from, to) for a staff period */
    private static function period(string $period): array
    {
        $today = Dates::today();
        $end = Dates::dayBoundUtc(Dates::addDays($today, 1));
        return match ($period) {
            'last_month' => [Dates::dayBoundUtc(Dates::monthStart($today, -1)), Dates::dayBoundUtc(Dates::monthStart($today))],
            '90d' => [Dates::dayBoundUtc(Dates::addDays($today, -89)), $end],
            '12m' => [Dates::dayBoundUtc(Dates::addDays($today, -364)), $end],
            'all' => ['2000-01-01 00:00:00', $end],
            default => [Dates::dayBoundUtc(Dates::monthStart($today)), $end],
        };
    }

    /** Revenue target for a staff period: the month's target, or the sum of the months it covers. */
    private static function periodTarget(array $a, string $period): float
    {
        $today = Dates::today();
        $months = match ($period) {
            'month' => [substr($today, 0, 7)],
            'last_month' => [substr(Dates::monthStart($today, -1), 0, 7)],
            '90d' => array_map(static fn ($k) => substr(Dates::monthStart($today, -$k), 0, 7), [0, 1, 2]),
            '12m' => array_map(static fn ($k) => substr(Dates::monthStart($today, -$k), 0, 7), range(0, 11)),
            default => (static function () use ($a, $today) {
                $out = [];
                for ($m = substr(Dates::dayOf((string) $a['created_at']), 0, 7) . '-01'; $m <= $today; $m = Dates::monthStart($m, 1)) {
                    $out[] = substr($m, 0, 7);
                }
                return $out;
            })(),
        };
        return (float) array_sum(array_map(static fn ($p) => SalesInsightsService::target((int) $a['id'], 'revenue', $p), $months));
    }

    /** @return array<string, float|int> AgentMetrics */
    private static function metrics(array $a, string $period): array
    {
        [$from, $to] = self::period($period);
        $m = SalesInsightsService::agentMetrics((int) $a['id'], $from, $to);
        $target = self::periodTarget($a, $period);
        return $m + [
            'target' => $target,
            'attainment' => $target > 0 ? round($m['revenue'] / $target * 100, 1) : 0,
            'conversion' => $m['leads'] ? round($m['customers'] / $m['leads'] * 100, 1) : 0,
        ];
    }

    private static function sum(array $list): array
    {
        $t = ['leads' => 0, 'customers' => 0, 'sales' => 0, 'revenue' => 0.0, 'commission' => 0.0, 'target' => 0.0];
        foreach ($list as $m) {
            foreach ($t as $k => $v) {
                $t[$k] = $v + $m[$k];
            }
        }
        return $t + ['attainment' => $t['target'] > 0 ? round($t['revenue'] / $t['target'] * 100, 1) : 0, 'conversion' => $t['leads'] ? round($t['customers'] / $t['leads'] * 100, 1) : 0];
    }

    private static function row(array $a, string $period): array
    {
        return [
            'id' => $a['agent_code'],
            'name' => $a['full_name'],
            'email' => $a['email'],
            'region' => (string) ($a['region'] ?? ''),
            'status' => self::status($a),
            'commissionRate' => (float) ($a['commission_rate'] ?? SalesService::defaultRate()),
            'monthlyTarget' => SalesInsightsService::target((int) $a['id'], 'revenue', substr(Dates::today(), 0, 7)),
        ] + self::metrics($a, $period);
    }

    // ------------------------------------------------------------------ queries

    /** GET /api/sales-agents?search&status&region&period&sort&dir&page&page_size */
    public static function list(Request $request): array
    {
        $period = in_array($p = (string) $request->query('period', 'month'), self::PERIODS, true) ? $p : 'month';
        $agents = self::all();
        $allRows = array_map(static fn ($a) => self::row($a, $period), $agents);
        $term = mb_strtolower(trim((string) $request->query('search', '')));
        $status = (string) $request->query('status', 'all');
        $region = (string) $request->query('region', 'all');
        $rows = array_values(array_filter($allRows, static fn ($r) => (!in_array($status, self::STATUSES, true) || $r['status'] === $status)
            && ($region === 'all' || $region === '' || $r['region'] === $region)
            && ($term === '' || str_contains(mb_strtolower("{$r['name']} {$r['email']} {$r['id']} {$r['region']}"), $term))));
        $sort = (string) $request->query('sort', 'revenue');
        $dir = strtolower((string) $request->query('dir', 'desc')) === 'asc' ? 1 : -1;
        usort($rows, static fn ($x, $y) => ($sort === 'name' ? strcmp($x['name'], $y['name']) : (($x[$sort] ?? 0) <=> ($y[$sort] ?? 0))) * $dir ?: strcmp($x['name'], $y['name']));
        ['page' => $page, 'per' => $per] = SalesService::paging($request);
        $pages = max(1, (int) ceil(count($rows) / $per));
        $page = min($page, $pages);
        $working = array_filter($allRows, static fn ($r) => $r['status'] !== 'inactive');
        $top = array_values(array_filter($working, static fn ($r) => $r['attainment'] >= 100));
        usort($top, static fn ($x, $y) => $y['attainment'] <=> $x['attainment']);
        return [
            'items' => array_slice($rows, ($page - 1) * $per, $per),
            'total' => count($rows),
            'page' => $page,
            'pageCount' => $pages,
            'regions' => array_values(array_unique(array_filter(array_map(static fn ($a) => (string) $a['region'], $agents)))),
            'stats' => [
                'total' => count($allRows),
                'active' => count(array_filter($allRows, static fn ($r) => $r['status'] === 'active')),
                'onLeave' => count(array_filter($allRows, static fn ($r) => $r['status'] === 'on_leave')),
                'topPerformers' => array_map(static fn ($r) => ['id' => $r['id'], 'name' => $r['name'], 'attainment' => $r['attainment']], $top),
                'revenue' => round(array_sum(array_column($allRows, 'revenue')), 2),
                'sales' => array_sum(array_column($allRows, 'sales')),
            ],
            'can' => self::can($request),
        ];
    }

    /** @return array<string, bool|float> */
    private static function can(Request $request): array
    {
        return [
            'create' => PermissionMiddleware::allows($request, 'sales_agents.create'),
            'edit' => PermissionMiddleware::allows($request, 'sales_agents.edit'),
            'assignLeads' => PermissionMiddleware::allows($request, 'leads.assign'),
            'maxRate' => (float) self::maxRate($request),
        ];
    }

    private static function maxRate(Request $request): string
    {
        return Money::of((string) Config::get(($request->user['role_slug'] ?? '') === 'super_admin' ? 'app.sales.max_rate' : 'app.sales.admin_max_rate', '10'));
    }

    /** GET /api/sales-agents/{code} — everything on the agent's profile page. */
    public static function show(Request $request, string $code): array
    {
        CommissionService::releaseDue($request);
        $a = self::find($code);
        $id = (int) $a['id'];
        $leads = DB::all('SELECT l.*, c.title AS course_title, s.student_code FROM sales_leads l LEFT JOIN courses c ON c.id = l.course_id LEFT JOIN students s ON s.id = l.student_id
                           WHERE l.sales_agent_id = ? AND l.deleted_at IS NULL ORDER BY l.created_at DESC, l.id DESC LIMIT 500', [$id]);
        $orders = DB::all(
            "SELECT o.*, s.student_code, s.full_name AS student_name,
                    (SELECT GROUP_CONCAT(c.title SEPARATOR ', ') FROM order_items oi JOIN courses c ON c.id = oi.course_id WHERE oi.order_id = o.id) AS course_title
               FROM orders o JOIN sales_orders so ON so.order_id = o.id LEFT JOIN students s ON s.id = o.student_id
              WHERE so.sales_agent_id = ? ORDER BY o.placed_at DESC, o.id DESC LIMIT 500",
            [$id],
        );
        $customers = DB::all(
            "SELECT s.student_code, s.full_name, s.email, s.status, MIN(l.converted_at) AS joined_at,
                    (SELECT COUNT(*) FROM orders o JOIN sales_orders so ON so.order_id = o.id WHERE so.sales_agent_id = l.sales_agent_id AND o.student_id = s.id AND o.status NOT IN ('cancelled', 'refunded')) AS orders,
                    (SELECT COALESCE(SUM(o.total - o.amount_refunded), 0) FROM orders o JOIN sales_orders so ON so.order_id = o.id WHERE so.sales_agent_id = l.sales_agent_id AND o.student_id = s.id AND o.status IN ('confirmed', 'completed')) AS revenue
               FROM sales_leads l JOIN students s ON s.id = l.student_id
              WHERE l.sales_agent_id = ? AND l.status = 'converted' AND l.deleted_at IS NULL GROUP BY s.id, s.student_code, s.full_name, s.email, s.status, l.sales_agent_id ORDER BY joined_at DESC",
            [$id],
        );
        $commissions = self::commissionRows(['c.beneficiary_user_id = ?'], [$id]);
        $ranked = array_map(static fn ($x) => ['id' => $x['agent_code'], 'attainment' => self::metrics($x, '90d')['attainment']],
            array_filter(self::all(), static fn ($x) => self::status($x) !== 'inactive'));
        usort($ranked, static fn ($x, $y) => $y['attainment'] <=> $x['attainment']);
        $rank = array_search($a['agent_code'], array_column($ranked, 'id'), true);
        $paidOrders = array_filter($orders, static fn ($o) => in_array($o['status'], ['confirmed', 'completed'], true));
        return [
            'agent' => self::present($a),
            'month' => self::metrics($a, 'month'),
            'lastMonth' => self::metrics($a, 'last_month'),
            'quarter' => self::metrics($a, '90d'),
            'lifetime' => self::metrics($a, 'all'),
            'rank' => $rank === false ? null : $rank + 1,
            'leads' => array_map(static fn ($l) => self::presentLead($l, (string) $a['agent_code']), $leads),
            'customers' => array_map(static fn ($c) => [
                'id' => $c['student_code'], 'name' => $c['full_name'], 'email' => (string) $c['email'], 'joinedAt' => AuthService::iso($c['joined_at']),
                'orders' => (int) $c['orders'], 'revenue' => (float) $c['revenue'], 'status' => $c['status'],
            ], $customers),
            'orders' => array_map(static fn ($o) => [
                'id' => $o['order_number'], 'studentId' => (string) $o['student_code'], 'studentName' => (string) $o['student_name'], 'courseTitle' => (string) $o['course_title'],
                'amount' => (float) $o['total'], 'refundAmount' => (float) $o['amount_refunded'], 'status' => self::orderStatus($o),
                'createdAt' => AuthService::iso($o['placed_at']), 'paidAt' => AuthService::iso($o['confirmed_at']), 'method' => $o['payment_method'] ?: 'cash',
            ], $orders),
            'commissions' => $commissions,
            'commissionSummary' => SalesCommissionService::summary($id),
            'months' => self::months([$a]),
            'activity' => self::activity($a),
            'topCourses' => self::topCourses(array_values(array_map(static fn ($o) => (int) $o['id'], $paidOrders))),
            'wallet' => self::wallet($id),
            'payout' => [
                'method' => $a['payout_method'], 'methodLabel' => $a['payout_method'] ? (AffiliateService::PAYOUT_METHODS[$a['payout_method']] ?? $a['payout_method']) : null,
                'bank' => $a['payout_bank'], 'accountTitle' => $a['payout_account_title'],
                'account' => $a['payout_account'] ? AffiliateService::maskAccount($a['payout_account']) : null,
            ],
            'can' => self::can($request),
        ];
    }

    /** Orders as the admin profile shows them. */
    private static function orderStatus(array $o): string
    {
        return match ($o['status']) {
            'confirmed', 'completed' => (float) $o['amount_refunded'] > 0 ? 'partially_refunded' : 'paid',
            'refunded' => 'refunded',
            'cancelled' => 'cancelled',
            default => 'pending',
        };
    }

    /** The agent's sales wallet (null before their first commission). */
    private static function wallet(int $userId): ?array
    {
        $w = DB::first("SELECT * FROM wallets WHERE user_id = ? AND owner_type = 'sales_agent'", [$userId]);
        return $w ? [
            'id' => WalletService::number((int) $w['id']), 'status' => $w['status'], 'available' => (float) $w['available_balance'],
            'pending' => (float) $w['pending_balance'], 'reserved' => (float) $w['reserved_balance'], 'paid' => (float) $w['lifetime_paid'],
            'owed' => (float) $w['amount_owed'], 'reconciliation' => WalletReconciliationService::checkWallet((int) $w['id']),
        ] : null;
    }

    /** @param list<array<string, mixed>> $agents @return list<array<string, mixed>> MonthPoint, oldest first */
    private static function months(array $agents, int $count = 12): array
    {
        $today = Dates::today();
        $out = [];
        for ($i = $count - 1; $i >= 0; $i--) {
            $start = Dates::monthStart($today, -$i);
            $from = Dates::dayBoundUtc($start);
            $to = Dates::dayBoundUtc(Dates::monthStart($start, 1));
            $m = ['revenue' => 0.0, 'target' => 0.0, 'sales' => 0, 'leads' => 0, 'commission' => 0.0];
            foreach ($agents as $a) {
                $x = SalesInsightsService::agentMetrics((int) $a['id'], $from, $to);
                $m['revenue'] += $x['revenue'];
                $m['sales'] += $x['sales'];
                $m['leads'] += $x['leads'];
                $m['commission'] += $x['commission'];
                $m['target'] += SalesInsightsService::target((int) $a['id'], 'revenue', substr($start, 0, 7));
            }
            $out[] = ['label' => gmdate('M y', strtotime($start . ' UTC')), 'month' => substr($start, 0, 7)] + array_map(static fn ($v) => is_float($v) ? round($v, 2) : $v, $m);
        }
        return $out;
    }

    /** @param list<int> $orderIds */
    private static function topCourses(array $orderIds): array
    {
        if (!$orderIds) {
            return [];
        }
        $orderIds = array_values($orderIds);
        $in = implode(',', array_fill(0, count($orderIds), '?'));
        return array_map(static fn ($r) => ['title' => $r['title'], 'sales' => (int) $r['n'], 'revenue' => (float) $r['revenue']], DB::all(
            "SELECT c.title, COUNT(*) AS n, COALESCE(SUM(oi.total), 0) AS revenue FROM order_items oi JOIN courses c ON c.id = oi.course_id
              WHERE oi.order_id IN ({$in}) GROUP BY c.id, c.title ORDER BY revenue DESC LIMIT 6",
            $orderIds,
        ));
    }

    /** @return list<array<string, mixed>> account events, lead work and sales, newest first */
    private static function activity(array $a): array
    {
        $id = (int) $a['id'];
        $items = [];
        foreach (DB::all("SELECT l.id, l.action, l.description, l.created_at, u.full_name FROM user_activity_logs l LEFT JOIN users u ON u.id = l.user_id
                           WHERE l.target_type = 'sales_agent' AND l.target_id = ? ORDER BY l.id DESC LIMIT 30", [$id]) as $e) {
            $items[] = ['id' => 'e-' . $e['id'], 'at' => AuthService::iso($e['created_at']), 'kind' => str_contains($e['action'], 'created') ? 'account' : 'admin',
                'text' => $e['description'], 'actor' => $e['full_name'] ?? 'System'];
        }
        foreach (DB::all("SELECT a.id, a.kind, a.title, a.detail, a.created_at, l.full_name FROM sales_lead_activities a JOIN sales_leads l ON l.id = a.lead_id
                           WHERE a.sales_agent_id = ? ORDER BY a.id DESC LIMIT 40", [$id]) as $x) {
            $kind = match ($x['kind']) { 'created', 'assigned' => 'lead', 'contact' => 'call', 'follow_up' => 'meeting', 'order', 'payment', 'converted' => 'sale', default => 'lead' };
            $items[] = ['id' => 'a-' . $x['id'], 'at' => AuthService::iso($x['created_at']), 'kind' => $kind,
                'text' => "{$x['full_name']}: {$x['title']}" . ($x['detail'] ? " — {$x['detail']}" : ''), 'actor' => $a['full_name']];
        }
        usort($items, static fn ($x, $y) => strcmp((string) $y['at'], (string) $x['at']));
        return array_slice($items, 0, 50);
    }

    /** GET /api/sales-agents/team?period — totals, previous period, 12 months, leaderboard, pipeline, top courses. */
    public static function team(Request $request): array
    {
        $period = in_array($p = (string) $request->query('period', 'month'), self::PERIODS, true) ? $p : 'month';
        $agents = self::all();
        $rows = array_map(static fn ($a) => self::row($a, $period), $agents);
        $totals = self::sum($rows);
        $previous = null;
        if ($period !== 'all') {
            [$from, $to] = self::period($period);
            [$pFrom, $pTo] = $period === 'month' ? self::period('last_month')
                : [gmdate('Y-m-d H:i:s', 2 * strtotime($from . ' UTC') - strtotime($to . ' UTC')), $from];
            $previous = self::sum(array_map(static function ($a) use ($pFrom, $pTo, $period) {
                $m = SalesInsightsService::agentMetrics((int) $a['id'], $pFrom, $pTo);
                return $m + ['target' => self::periodTarget($a, $period === 'month' ? 'last_month' : $period)];
            }, $agents));
        }
        [$from, $to] = self::period($period);
        $pipeline = array_map(static function ($status) use ($from, $to) {
            $r = DB::first('SELECT COUNT(*) AS n, COALESCE(SUM(expected_value), 0) AS v FROM sales_leads WHERE status = ? AND deleted_at IS NULL AND sales_agent_id IS NOT NULL AND created_at >= ? AND created_at < ?',
                [$status, $from, $to]) ?? [];
            return ['stage' => $status, 'count' => (int) $r['n'], 'value' => (float) $r['v']];
        }, SalesService::LEAD_STATUSES);
        $orderIds = array_map('intval', array_column(DB::all("SELECT o.id FROM orders o JOIN sales_orders so ON so.order_id = o.id WHERE o.status IN ('confirmed', 'completed') AND o.placed_at >= ? AND o.placed_at < ?", [$from, $to]), 'id'));
        $leaderboard = array_values(array_filter($rows, static fn ($r) => $r['status'] !== 'inactive' || $r['revenue'] > 0));
        usort($leaderboard, static fn ($x, $y) => $y['attainment'] <=> $x['attainment'] ?: $y['revenue'] <=> $x['revenue']);
        return [
            'period' => $period,
            'totals' => $totals + ['avgDeal' => $totals['sales'] ? round($totals['revenue'] / $totals['sales']) : 0],
            'previous' => $previous,
            'months' => self::months($agents),
            'leaderboard' => $leaderboard,
            'pipeline' => $pipeline,
            'topCourses' => self::topCourses($orderIds),
        ];
    }

    /** GET /api/sales-agents/commissions?search&agent&status&page&page_size — every agent's sales commissions. */
    public static function commissions(Request $request): array
    {
        CommissionService::releaseDue($request);
        $agents = self::all();
        $where = [];
        $params = [];
        if (($agent = trim((string) $request->query('agent', 'all'))) !== '' && $agent !== 'all') {
            $where[] = 'p.agent_code = ?';
            $params[] = strtoupper($agent);
        }
        $map = ['pending' => ['pending'], 'approved' => ['available'], 'paid' => ['paid'], 'rejected' => ['cancelled'], 'reversed' => ['reversed']];
        if (isset($map[$s = (string) $request->query('status', 'all')])) {
            $where[] = 'c.status = ?';
            $params[] = $map[$s][0];
        }
        if (($q = trim((string) $request->query('search', ''))) !== '') {
            $like = '%' . addcslashes($q, '\\%_') . '%';
            $where[] = '(o.order_number LIKE ? OR s.full_name LIKE ? OR co.title LIKE ? OR u.full_name LIKE ?)';
            array_push($params, $like, $like, $like, $like);
        }
        $items = self::commissionRows($where, $params, true);
        ['page' => $page, 'per' => $per] = SalesService::paging($request);
        $pages = max(1, (int) ceil(count($items) / $per));
        $page = min($page, $pages);
        $monthFrom = Dates::dayBoundUtc(Dates::monthStart(Dates::today()));
        $summary = SalesCommissionService::summary(null);
        return [
            'summary' => $summary + ['thisMonth' => SalesCommissionService::summary(null, $monthFrom, '9999-12-31 00:00:00')['earned']],
            'agents' => array_map(static function ($a) {
                $s = SalesCommissionService::summary((int) $a['id']);
                return ['id' => $a['agent_code'], 'name' => $a['full_name'], 'status' => self::status($a), 'rate' => (float) ($a['commission_rate'] ?? SalesService::defaultRate()),
                    'sales' => (int) DB::value("SELECT COUNT(*) FROM commissions WHERE source_type = 'sales_agent' AND beneficiary_user_id = ?", [(int) $a['id']]),
                    'earned' => $s['earned'], 'onHold' => $s['onHold'], 'payable' => $s['payable'], 'paid' => $s['paid']];
            }, $agents),
            'items' => array_slice($items, ($page - 1) * $per, $per),
            'total' => count($items),
            'page' => $page,
            'pageCount' => $pages,
            'nextPayroll' => null,
            'validationDays' => SalesService::validationDays(),
        ];
    }

    /** @return list<array<string, mixed>> AgentCommission rows (status in the admin's words), newest first */
    private static function commissionRows(array $where, array $params, bool $withAgent = false): array
    {
        $status = ['pending' => 'pending', 'available' => 'approved', 'paid' => 'paid', 'cancelled' => 'rejected', 'reversed' => 'reversed'];
        $rows = DB::all(
            "SELECT c.*, o.order_number, o.total AS order_total, s.student_code, s.full_name AS student_name, co.title AS course_title, p.agent_code, u.full_name AS agent_name
               FROM commissions c JOIN orders o ON o.id = c.order_id LEFT JOIN students s ON s.id = c.student_id LEFT JOIN courses co ON co.id = c.course_id
               JOIN users u ON u.id = c.beneficiary_user_id LEFT JOIN sales_agent_profiles p ON p.user_id = c.beneficiary_user_id
              WHERE " . implode(' AND ', ["c.source_type = 'sales_agent'", ...$where]) . ' ORDER BY c.earned_at DESC, c.id DESC LIMIT 2000',
            $params,
        );
        return array_map(static fn ($c) => [
            'id' => CommissionService::number((int) $c['id']),
            'orderId' => $c['order_number'],
            'customerId' => (string) $c['student_code'],
            'customerName' => (string) $c['student_name'],
            'courseTitle' => (string) $c['course_title'],
            'orderAmount' => (float) $c['base_amount'],
            'rate' => (float) $c['rate'],
            'amount' => (float) (in_array($c['status'], CommissionService::LIVE, true) ? Money::sub(Money::of($c['amount']), Money::of($c['reversed_amount'])) : Money::of($c['amount'])),
            'status' => $status[$c['status']] ?? $c['status'],
            'earnedAt' => AuthService::iso($c['earned_at']),
            'payrollAt' => AuthService::iso($c['available_at'] ?? $c['validation_ends_at']),
        ] + ($withAgent ? ['agentId' => (string) $c['agent_code'], 'agentName' => $c['agent_name']] : []), $rows);
    }

    /** GET /api/sales-agents/options — regions, courses and lead sources for the staff forms. */
    public static function options(Request $request): array
    {
        return [
            'regions' => array_values(array_unique(array_filter(array_merge(
                ['Lahore', 'Karachi', 'Islamabad', 'Rawalpindi', 'Faisalabad', 'Multan', 'Peshawar', 'Dubai'],
                array_column(DB::all('SELECT DISTINCT region FROM sales_agent_profiles WHERE region IS NOT NULL'), 'region'),
            )))),
            'courses' => SalesService::courses(),
            'sources' => SalesService::SOURCES,
            'statuses' => SalesService::LEAD_STATUSES,
            'defaultRate' => (float) SalesService::defaultRate(),
            'minRate' => (float) Money::of((string) Config::get('app.sales.min_rate', '1')),
            'maxRate' => (float) self::maxRate($request),
            'minTarget' => (int) Config::get('app.sales.min_target', 10000),
            'maxTarget' => (int) Config::get('app.sales.max_target', 5000000),
            'payoutMethods' => array_map(static fn ($k, $v) => ['value' => $k, 'label' => $v], array_keys(AffiliateService::PAYOUT_METHODS), AffiliateService::PAYOUT_METHODS),
            'can' => self::can($request),
        ];
    }

    // ------------------------------------------------------------------ changes

    /**
     * POST /api/sales-agents {name, email, phone, region, target, rate, status, password} — a Team
     * user with the sales_agent role (must change the temporary password at first sign-in), their
     * agent profile and this month's revenue target, in one transaction.
     */
    public static function create(Request $request): array
    {
        $name = trim((string) preg_replace('/\s+/', ' ', $request->str('name')));
        $email = mb_strtolower($request->str('email'));
        $phone = $request->str('phone');
        $region = $request->str('region');
        $status = $request->str('status') ?: 'active';
        $password = $request->text('password');
        $errors = array_filter([
            'name' => Validator::name($name),
            'email' => Validator::email($email),
            'phone' => Validator::phone($phone),
            'password' => Validator::password($password, 'Set a temporary password.'),
        ]);
        if (!isset($errors['email']) && ($owner = User::emailOwner($email))) {
            $errors['email'] = $owner['deleted_at'] ? 'This email belongs to a deleted account.' : 'Another account already uses this email.';
        }
        if ($region === '' || mb_strlen($region) > 80) {
            $errors['region'] = 'Choose a region.';
        }
        if (!in_array($status, self::STATUSES, true)) {
            $errors['status'] = 'Choose a status.';
        }
        [$target, $targetError] = self::readTarget($request->input('target'));
        if ($targetError) {
            $errors['target'] = $targetError;
        }
        [$rate, $rateError] = self::readRate($request, $request->input('rate'));
        if ($rateError) {
            $errors['rate'] = $rateError;
        }
        if ($errors) {
            throw HttpException::validation($errors, 'Please correct the highlighted fields.');
        }
        $id = DB::transaction(function () use ($request, $name, $email, $phone, $region, $status, $password, $target, $rate): int {
            $username = self::username($email);
            $by = $request->userId() ?: null;
            DB::query(
                "INSERT INTO users (uuid, full_name, email, username, phone, password_hash, must_change_password, role_id, department_id, job_title, city, status, created_by)
                 VALUES (?, ?, ?, ?, ?, ?, 1, (SELECT id FROM roles WHERE slug = 'sales_agent'), (SELECT id FROM departments WHERE slug = 'sales'), 'Sales Agent', ?, ?, ?)",
                [Str::uuid(), $name, $email, $username, $phone, password_hash($password, PASSWORD_DEFAULT), $region, $status === 'inactive' ? 'inactive' : 'active', $by],
            );
            $id = DB::lastId();
            DB::query("INSERT INTO sales_agent_profiles (user_id, agent_code, region, commission_rate, availability, created_by, updated_by) VALUES (?, CONCAT('AGT-', LPAD(?, 4, '0')), ?, ?, ?, ?, ?)",
                [$id, $id, $region, $rate, $status === 'on_leave' ? 'on_leave' : 'active', $by, $by]);
            DB::query("INSERT INTO sales_targets (sales_agent_id, period, metric, target, set_by) VALUES (?, ?, 'revenue', ?, ?)", [$id, substr(Dates::today(), 0, 7), $target, $by]);
            $code = (string) DB::value('SELECT agent_code FROM sales_agent_profiles WHERE user_id = ?', [$id]);
            ActivityLogger::log($request, 'sales_agents.created', "Added sales agent {$name} ({$code}) to the {$region} team · target PKR " . number_format((float) $target) . " · {$rate}% commission",
                $id, ['code' => $code, 'region' => $region, 'target' => $target, 'rate' => $rate, 'status' => $status], null, 'sales_agent');
            return $id;
        });
        return self::present(DB::first(self::COLUMNS . ' WHERE u.id = ?', [$id]));
    }

    private static function username(string $email): string
    {
        $base = substr((string) preg_replace('/[^a-z0-9._-]/', '', strtolower(explode('@', $email)[0])), 0, 30) ?: 'agent';
        $name = strlen($base) < 3 ? $base . 'agent' : $base;
        for ($i = 0; DB::value('SELECT 1 FROM users WHERE username = ?', [$name]); $i++) {
            $name = substr($base, 0, 26) . random_int(100, 9999);
        }
        return $name;
    }

    /** @return array{0: string, 1: ?string} */
    private static function readTarget(mixed $raw): array
    {
        $raw = is_string($raw) ? str_replace([',', ' '], '', $raw) : $raw;
        $min = (int) Config::get('app.sales.min_target', 10000);
        $max = (int) Config::get('app.sales.max_target', 5000000);
        if (!is_numeric($raw)) {
            return ['0.00', 'Enter a monthly target.'];
        }
        if ((float) $raw < $min || (float) $raw > $max) {
            return ['0.00', 'Enter a target between PKR ' . number_format($min) . ' and PKR ' . number_format($max) . '.'];
        }
        return [Money::of((string) round((float) $raw)), null];
    }

    /** @return array{0: string, 1: ?string} */
    private static function readRate(Request $request, mixed $raw): array
    {
        $raw = is_string($raw) ? trim($raw) : $raw;
        $min = Money::of((string) Config::get('app.sales.min_rate', '1'));
        $max = self::maxRate($request);
        if (!is_numeric($raw)) {
            return ['0.00', 'Enter a commission rate.'];
        }
        $rate = Money::of((string) $raw);
        if (Money::cmp($rate, $max) > 0) {
            return [$rate, ($request->user['role_slug'] ?? '') === 'super_admin' ? "The rate can be at most {$max}%." : 'Rates above ' . rtrim(rtrim($max, '0'), '.') . '% need Super Admin approval.'];
        }
        if (Money::cmp($rate, $min) < 0) {
            return [$rate, 'The rate must be at least ' . rtrim(rtrim($min, '0'), '.') . '%.'];
        }
        if (bcmul($rate, '2', 2) !== bcadd(bcmul($rate, '2', 0), '0', 2)) {
            return [$rate, 'Use whole or half percentages.'];
        }
        return [$rate, null];
    }

    /** POST /api/sales-agents/{code}/status {status: active|on_leave|inactive} */
    public static function setStatus(Request $request, string $code): array
    {
        $to = $request->str('status');
        if (!in_array($to, self::STATUSES, true)) {
            throw HttpException::validation(['status' => 'Choose a status.'], 'Choose a status.');
        }
        $a = self::find($code);
        $from = self::status($a);
        if ($from !== $to) {
            DB::transaction(function () use ($request, $a, $from, $to): void {
                $id = (int) $a['id'];
                DB::query('UPDATE users SET status = ? WHERE id = ?', [$to === 'inactive' ? 'inactive' : 'active', $id]);
                DB::query('UPDATE sales_agent_profiles SET availability = ?, updated_by = ? WHERE user_id = ?', [$to === 'on_leave' ? 'on_leave' : 'active', $request->userId() ?: null, $id]);
                if ($to === 'inactive') {
                    Session::revokeAllFor($id);
                }
                $labels = ['active' => 'active', 'on_leave' => 'on leave', 'inactive' => 'inactive'];
                ActivityLogger::log($request, 'sales_agents.status_changed', "Status changed to {$labels[$to]}", $id, ['from' => $from, 'to' => $to], null, 'sales_agent');
            });
        }
        return self::present(self::find($code));
    }

    /** POST /api/sales-agents/{code}/target {target} — this month's revenue target (carried forward). */
    public static function setTarget(Request $request, string $code): array
    {
        [$target, $error] = self::readTarget($request->input('target'));
        if ($error) {
            throw HttpException::validation(['target' => $error], $error);
        }
        $a = self::find($code);
        $period = substr(Dates::today(), 0, 7);
        $before = SalesInsightsService::target((int) $a['id'], 'revenue', $period);
        DB::transaction(function () use ($request, $a, $period, $target, $before): void {
            DB::query("INSERT INTO sales_targets (sales_agent_id, period, metric, target, set_by) VALUES (?, ?, 'revenue', ?, ?)
                       ON DUPLICATE KEY UPDATE target = VALUES(target), set_by = VALUES(set_by)", [(int) $a['id'], $period, $target, $request->userId() ?: null]);
            ActivityLogger::log($request, 'sales_agents.target_changed',
                'Monthly target changed from PKR ' . number_format($before) . ' to PKR ' . number_format((float) $target), (int) $a['id'], ['from' => $before, 'to' => (float) $target, 'period' => $period], null, 'sales_agent');
        });
        return self::present(self::find($code));
    }

    /** POST /api/sales-agents/{code}/rate {rate} — applies to sales recorded from now on. */
    public static function setRate(Request $request, string $code): array
    {
        [$rate, $error] = self::readRate($request, $request->input('rate'));
        if ($error) {
            throw HttpException::validation(['rate' => $error], $error);
        }
        $a = self::find($code);
        $before = $a['commission_rate'] ?? SalesService::defaultRate();
        DB::transaction(function () use ($request, $a, $rate, $before): void {
            DB::query('UPDATE sales_agent_profiles SET commission_rate = ?, updated_by = ? WHERE user_id = ?', [$rate, $request->userId() ?: null, (int) $a['id']]);
            ActivityLogger::log($request, 'sales_agents.rate_changed', "Commission changed from {$before}% to {$rate}% (future sales only)", (int) $a['id'],
                ['from' => $before, 'to' => $rate], null, 'sales_agent');
        });
        return self::present(self::find($code));
    }

    /** PUT /api/sales-agents/{code} {region?, phone?, payout?: {method, bank, accountTitle, account}} */
    public static function update(Request $request, string $code): array
    {
        $a = self::find($code);
        $body = (array) $request->input();
        $errors = [];
        $profile = [];
        $user = [];
        if (array_key_exists('region', $body)) {
            $region = $request->str('region');
            if ($region === '' || mb_strlen($region) > 80) {
                $errors['region'] = 'Choose a region.';
            }
            $profile['region'] = $region;
        }
        if (array_key_exists('phone', $body)) {
            if ($e = Validator::phone($request->str('phone'))) {
                $errors['phone'] = $e;
            }
            $user['phone'] = $request->str('phone');
        }
        if (is_array($body['payout'] ?? null)) {
            $p = $body['payout'];
            $method = is_string($p['method'] ?? null) ? $p['method'] : '';
            $account = is_scalar($p['account'] ?? null) ? preg_replace('/\s+/', '', (string) $p['account']) : '';
            $title = is_scalar($p['accountTitle'] ?? null) ? trim((string) $p['accountTitle']) : '';
            $bank = is_scalar($p['bank'] ?? null) ? trim((string) $p['bank']) : '';
            if (!isset(AffiliateService::PAYOUT_METHODS[$method])) {
                $errors['payout.method'] = 'Choose a payout method.';
            }
            if (!preg_match('/^[A-Za-z0-9]{6,34}$/', (string) $account)) {
                $errors['payout.account'] = 'Enter the account number, IBAN or mobile wallet number.';
            }
            if (mb_strlen($title) < 3 || mb_strlen($title) > 120) {
                $errors['payout.accountTitle'] = 'Enter the account title.';
            }
            if ($method === 'bank_transfer' && ($bank === '' || mb_strlen($bank) > 80)) {
                $errors['payout.bank'] = 'Enter the bank name.';
            }
            $profile += ['payout_method' => $method, 'payout_bank' => $bank ?: null, 'payout_account_title' => $title, 'payout_account' => $account];
        }
        if ($errors) {
            throw HttpException::validation($errors, 'Please correct the highlighted fields.');
        }
        if ($profile || $user) {
            DB::transaction(function () use ($request, $a, $profile, $user): void {
                if ($profile) {
                    $profile['updated_by'] = $request->userId() ?: null;
                    DB::query('UPDATE sales_agent_profiles SET ' . implode(', ', array_map(static fn ($c) => "{$c} = ?", array_keys($profile))) . ' WHERE user_id = ?', [...array_values($profile), (int) $a['id']]);
                }
                if ($user) {
                    DB::query('UPDATE users SET phone = ? WHERE id = ?', [$user['phone'], (int) $a['id']]);
                }
                // Payout account numbers are never logged — only that they changed.
                $fields = array_map(static fn ($k) => str_starts_with($k, 'payout_') ? 'payout details' : $k, array_keys(array_diff_key($profile + $user, ['updated_by' => 1])));
                ActivityLogger::log($request, 'sales_agents.updated', 'Updated ' . implode(', ', array_unique($fields)), (int) $a['id'], ['fields' => array_values(array_unique($fields))], null, 'sales_agent');
            });
        }
        return self::present(self::find($code));
    }

    // ------------------------------------------------------------------ leads (staff)

    /** POST /api/sales-agents/{code}/leads — a lead created by staff and assigned to the agent (leads.assign). */
    public static function addLead(Request $request, string $code): array
    {
        $a = self::find($code);
        if (self::status($a) === 'inactive') {
            throw HttpException::validation(['agent' => "{$a['full_name']} is inactive — leads can only go to active agents."], 'Leads can only go to active agents.');
        }
        $name = trim((string) preg_replace('/\s+/', ' ', $request->str('name')));
        $email = mb_strtolower(trim($request->str('email')));
        $phone = trim($request->str('phone'));
        $source = $request->str('source') ?: 'Other';
        $notes = trim($request->str('notes'));
        $company = trim($request->str('company'));
        $seats = $request->input('seats');
        $seats = is_numeric($seats) ? (int) $seats : 1;
        $course = SalesLeadService::course($request->input('courseId'));
        $errors = [];
        if (mb_strlen($name) < 2 || mb_strlen($name) > 120) {
            $errors['name'] = "Enter the contact's name.";
        }
        if ($email === '' && $phone === '') {
            $errors['phone'] = 'Add a phone number or an email.';
        }
        if ($email !== '' && Validator::email($email)) {
            $errors['email'] = 'Enter a valid email address.';
        }
        if ($phone !== '' && !preg_match('/^\+?[0-9][0-9\s-]{8,17}$/', $phone)) {
            $errors['phone'] = 'Enter a valid phone number.';
        }
        if ($seats < 1 || $seats > 200) {
            $errors['seats'] = $seats > 200 ? 'For more than 200 seats, contact a Super Admin.' : 'Enter the number of seats.';
        }
        if (!in_array($source, SalesService::SOURCES, true)) {
            $errors['source'] = 'Choose a source.';
        }
        if (mb_strlen($notes) > 500) {
            $errors['notes'] = 'Keep notes under 500 characters.';
        }
        if ($errors) {
            throw HttpException::validation($errors, 'Please correct the highlighted fields.');
        }
        $price = $course ? (float) ($course['sale_price'] !== null && (float) $course['sale_price'] < (float) $course['price'] ? $course['sale_price'] : $course['price']) : 0.0;
        $note = trim(($company !== '' ? "Company: {$company}. " : '') . ($seats > 1 ? "{$seats} seats requested. " : '') . $notes);
        $id = DB::transaction(function () use ($request, $a, $name, $email, $phone, $source, $course, $price, $seats, $note): int {
            $by = $request->userId() ?: null;
            $now = DB::now();
            DB::query("INSERT INTO sales_leads (uuid, sales_agent_id, course_id, full_name, email, phone, phone_key, source, priority, status, funnel_stage, expected_value, notes,
                              assigned_at, assigned_by, created_by, updated_by)
                       VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?, 'medium', 'new', 0, ?, ?, ?, ?, ?, ?)",
                [(int) $a['id'], $course ? (int) $course['id'] : null, $name, $email ?: null, $phone ?: null, SalesService::phoneKey($phone), $source,
                    Money::of((string) round($price * $seats)), $note ?: null, $now, $by, $by, $by]);
            $id = DB::lastId();
            SalesService::activity($request, $id, (int) $a['id'], 'assigned', 'Lead assigned to you', 'By ' . ($request->user['full_name'] ?? 'TST') . " · source {$source}");
            ActivityLogger::log($request, 'sales.lead_assigned', 'Lead ' . SalesService::leadNumber($id) . " ({$name}) assigned to {$a['full_name']} ({$a['agent_code']})", (int) $a['id'],
                ['lead' => SalesService::leadNumber($id), 'source' => $source], null, 'sales_agent');
            return $id;
        });
        return self::presentLead(DB::first('SELECT l.*, c.title AS course_title, s.student_code FROM sales_leads l LEFT JOIN courses c ON c.id = l.course_id LEFT JOIN students s ON s.id = l.student_id WHERE l.id = ?', [$id]), (string) $a['agent_code']);
    }

    /** POST /api/sales-leads/{id}/assign {agent} — move a lead to another (active) agent (leads.assign). */
    public static function assignLead(Request $request, string $leadPublic): array
    {
        $leadId = SalesService::leadIdFrom($leadPublic) ?? 0;
        $to = self::find($request->str('agent'));
        if (self::status($to) === 'inactive') {
            throw HttpException::validation(['agent' => "{$to['full_name']} is inactive."], "{$to['full_name']} is inactive.");
        }
        DB::transaction(function () use ($request, $leadId, $to): void {
            $l = DB::first('SELECT l.*, u.full_name AS agent_name FROM sales_leads l LEFT JOIN users u ON u.id = l.sales_agent_id WHERE l.id = ? AND l.deleted_at IS NULL FOR UPDATE', [$leadId]);
            if (!$l) {
                throw HttpException::notFound('Lead not found.');
            }
            if ($l['status'] === 'converted') {
                throw HttpException::validation(['agent' => "Converted leads stay with the agent who sold to them."], 'Converted leads stay with the agent who sold to them.');
            }
            if ((int) $l['sales_agent_id'] === (int) $to['id']) {
                return;
            }
            DB::query('UPDATE sales_leads SET sales_agent_id = ?, assigned_at = ?, assigned_by = ?, updated_by = ? WHERE id = ?',
                [(int) $to['id'], DB::now(), $request->userId() ?: null, $request->userId() ?: null, $leadId]);
            DB::query("UPDATE sales_follow_ups SET sales_agent_id = ? WHERE lead_id = ? AND status = 'due'", [(int) $to['id'], $leadId]);
            SalesService::activity($request, $leadId, (int) $to['id'], 'assigned', 'Lead assigned to you', 'Reassigned from ' . ($l['agent_name'] ?? 'unassigned'));
            ActivityLogger::log($request, 'sales.lead_reassigned', 'Lead ' . SalesService::leadNumber($leadId) . ' reassigned from ' . ($l['agent_name'] ?? 'unassigned') . " to {$to['full_name']}",
                (int) $to['id'], ['lead' => SalesService::leadNumber($leadId), 'from' => $l['sales_agent_id'] ? (int) $l['sales_agent_id'] : null], null, 'sales_agent');
        });
        return ['lead' => SalesService::leadNumber($leadId), 'agent' => $to['agent_code']];
    }

    /** POST /api/sales-agents/{code}/leads/{leadId}/stage {stage} — staff move an agent's open lead (sales_agents.edit). */
    public static function setLeadStage(Request $request, string $code, string $leadPublic): array
    {
        $a = self::find($code);
        $to = $request->str('stage');
        if (!in_array($to, SalesService::LEAD_STATUSES, true) || $to === 'converted') {
            throw HttpException::validation(['stage' => 'A lead is converted when the customer buys a course.'], 'Choose another stage.');
        }
        $leadId = SalesService::leadIdFrom($leadPublic) ?? 0;
        DB::transaction(function () use ($request, $a, $leadId, $to): void {
            $l = DB::first('SELECT * FROM sales_leads WHERE id = ? AND sales_agent_id = ? AND deleted_at IS NULL FOR UPDATE', [$leadId, (int) $a['id']]);
            if (!$l) {
                throw HttpException::notFound('Lead not found.');
            }
            if ($l['status'] === 'converted') {
                throw HttpException::validation(['stage' => 'Converted leads are customers — manage them from Students.'], 'Converted leads are customers.');
            }
            if ($l['status'] === $to) {
                return;
            }
            DB::query('UPDATE sales_leads SET status = ?, funnel_stage = GREATEST(funnel_stage, ?), lost_reason = IF(? = \'lost\', COALESCE(lost_reason, \'No longer interested\'), NULL),
                              lost_at = IF(? = \'lost\', ?, NULL), updated_by = ? WHERE id = ?',
                [$to, SalesService::STAGE_OF[$to], $to, $to, DB::now(), $request->userId() ?: null, $leadId]);
            if ($to === 'lost') {
                SalesLeadService::cancelFollowUps($leadId);
            }
            SalesService::activity($request, $leadId, (int) $a['id'], 'status', 'Moved to ' . SalesService::STATUS_LABELS[$to] . ' by TST', 'From ' . SalesService::STATUS_LABELS[$l['status']]);
        });
        return ['lead' => SalesService::leadNumber($leadId), 'stage' => $to];
    }

    // ------------------------------------------------------------------ presentation

    /** @param array<string, mixed> $a row from COLUMNS → SalesAgent */
    public static function present(array $a): array
    {
        $events = DB::all("SELECT l.id, l.action, l.description, l.created_at, u.full_name FROM user_activity_logs l LEFT JOIN users u ON u.id = l.user_id
                            WHERE l.target_type = 'sales_agent' AND l.target_id = ? ORDER BY l.id", [(int) $a['id']]);
        $kind = static fn (string $action) => match (true) {
            str_contains($action, 'created') => 'created', str_contains($action, 'status') => 'status', str_contains($action, 'target') => 'target',
            str_contains($action, 'rate') => 'rate', default => 'created',
        };
        $status = self::status($a);
        return [
            'id' => $a['agent_code'],
            'name' => $a['full_name'],
            'email' => $a['email'],
            'phone' => (string) $a['phone'],
            'region' => (string) ($a['region'] ?? ''),
            'monthlyTarget' => SalesInsightsService::target((int) $a['id'], 'revenue', substr(Dates::today(), 0, 7)),
            'commissionRate' => (float) ($a['commission_rate'] ?? SalesService::defaultRate()),
            'status' => $status,
            'joinedAt' => AuthService::iso($a['created_at']),
            'leftAt' => null,
            'leadsPerWeek' => 0,
            'photo' => TeamService::photoUrl($a),
            'hasPayoutDetails' => !empty($a['payout_method']) && !empty($a['payout_account']),
            'events' => array_map(static fn ($e) => ['id' => (string) $e['id'], 'at' => AuthService::iso($e['created_at']), 'kind' => $kind((string) $e['action']),
                'text' => $e['description'], 'actor' => $e['full_name'] ?? 'System'], $events),
        ];
    }

    /** @param array<string, mixed> $l lead row → the admin's Lead shape (stage = the pipeline status) */
    public static function presentLead(array $l, string $agentCode): array
    {
        return [
            'id' => SalesService::leadNumber((int) $l['id']),
            'agentId' => $agentCode,
            'name' => $l['full_name'],
            'company' => null,
            'email' => (string) $l['email'],
            'phone' => (string) $l['phone'],
            'courseId' => $l['course_id'] === null ? null : (string) $l['course_id'],
            'courseTitle' => $l['course_title'] ?? null,
            'value' => (float) $l['expected_value'],
            'source' => (string) $l['source'],
            'stage' => $l['status'],
            'createdAt' => AuthService::iso($l['created_at']),
            'updatedAt' => AuthService::iso($l['updated_at']),
            'studentId' => $l['student_code'] ?? null,
            'notes' => (string) ($l['notes'] ?? ''),
        ];
    }
}
