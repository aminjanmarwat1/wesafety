<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\Request;
use App\Helpers\Dates;
use App\Helpers\Money;

/**
 * Sales Agent dashboard, performance and targets — computed on the server from the agent's own
 * leads, orders and commissions (nothing here is stored or sent by the browser).
 *
 * Definitions used everywhere:
 *   sale / revenue   an order the agent sold that is paid in full (confirmed or completed), by the
 *                    day it was placed, net of refunds; cancelled and fully refunded orders never count
 *   lead             a lead created in the period; customer = such a lead that converted
 *   conversion rate  customers ÷ leads × 100 (one decimal)
 *   commission       the agent's live sales commissions (amount − reversed) on those sales
 *   target           sales_targets for the month (carried forward from the latest earlier month)
 */
final class SalesInsightsService
{
    public const METRICS = ['revenue', 'orders', 'customers', 'conversions'];

    // ------------------------------------------------------------------ raw data (per agent)

    /** @return list<array{at: int, value: float, student: int, courses: list<int>, leadId: ?int, id: int}> paid sales, oldest first */
    private static function sales(int $agent, ?string $fromUtc = null, ?string $toUtc = null): array
    {
        $where = ["so.sales_agent_id = ?", "o.status IN ('confirmed', 'completed')"];
        $params = [$agent];
        if ($fromUtc !== null) {
            $where[] = 'o.placed_at BETWEEN ? AND ?';
            array_push($params, $fromUtc, $toUtc);
        }
        return array_map(static fn ($o) => [
            'id' => (int) $o['id'],
            'at' => strtotime($o['placed_at'] . ' UTC'),
            'value' => (float) Money::sub(Money::of($o['total']), Money::of($o['amount_refunded'])),
            'student' => (int) $o['student_id'],
            'courses' => array_map('intval', array_filter(explode(',', (string) $o['course_ids']))),
            'leadId' => $o['lead_id'] === null ? null : (int) $o['lead_id'],
            'commission' => (float) $o['commission'],
        ], DB::all(
            "SELECT o.id, o.placed_at, o.total, o.amount_refunded, o.student_id, so.lead_id,
                    (SELECT GROUP_CONCAT(oi.course_id) FROM order_items oi WHERE oi.order_id = o.id) AS course_ids,
                    (SELECT COALESCE(SUM(c.amount - c.reversed_amount), 0) FROM commissions c WHERE c.order_id = o.id AND c.source_type = 'sales_agent' AND c.status IN ('pending','available','paid')) AS commission
               FROM orders o JOIN sales_orders so ON so.order_id = o.id WHERE " . implode(' AND ', $where) . ' ORDER BY o.placed_at, o.id',
            $params,
        ));
    }

    /** @return list<array{at: int, stage: int, status: string, source: string, course: ?int}> leads, oldest first */
    private static function leads(int $agent, ?string $fromUtc = null, ?string $toUtc = null): array
    {
        $where = ['sales_agent_id = ?', 'deleted_at IS NULL'];
        $params = [$agent];
        if ($fromUtc !== null) {
            $where[] = 'created_at BETWEEN ? AND ?';
            array_push($params, $fromUtc, $toUtc);
        }
        return array_map(static fn ($l) => [
            'at' => strtotime($l['created_at'] . ' UTC'), 'stage' => (int) $l['funnel_stage'], 'status' => $l['status'],
            'source' => in_array($l['source'], SalesService::SOURCES, true) ? $l['source'] : 'Other', 'course' => $l['course_id'] === null ? null : (int) $l['course_id'],
            'id' => (int) $l['id'],
        ], DB::all('SELECT id, created_at, funnel_stage, status, source, course_id FROM sales_leads WHERE ' . implode(' AND ', $where) . ' ORDER BY created_at, id', $params));
    }

    /** [fromTs, toTs) for business days [from, to]. @return array{0: int, 1: int} */
    private static function bounds(string $from, string $to): array
    {
        return [strtotime(Dates::dayBoundUtc($from) . ' UTC'), strtotime(Dates::dayBoundUtc($to, true) . ' UTC') + 1];
    }

    /** @return array{leads: int, customers: int, qualified: int, interested: int, contacted: int, orders: int, revenue: float, commission: float, rate: float, aov: float} */
    private static function totals(array $sales, array $leads, int $from, int $to): array
    {
        $ls = array_values(array_filter($leads, static fn ($l) => $l['at'] >= $from && $l['at'] < $to));
        $os = array_values(array_filter($sales, static fn ($o) => $o['at'] >= $from && $o['at'] < $to));
        $customers = count(array_filter($ls, static fn ($l) => $l['stage'] === 3));
        $revenue = round(array_sum(array_column($os, 'value')), 2);
        return [
            'leads' => count($ls),
            'newLeads' => count(array_filter($ls, static fn ($l) => $l['status'] === 'new')),
            'customers' => $customers,
            'contacted' => count(array_filter($ls, static fn ($l) => $l['status'] !== 'new')),
            'qualified' => count(array_filter($ls, static fn ($l) => $l['stage'] >= 1)),
            'interested' => count(array_filter($ls, static fn ($l) => $l['stage'] >= 2)),
            'orders' => count($os),
            'revenue' => $revenue,
            'commission' => round(array_sum(array_column($os, 'commission')), 2),
            'rate' => count($ls) ? round($customers / count($ls) * 100, 1) : 0.0,
            'aov' => count($os) ? round($revenue / count($os)) : 0.0,
            '_leads' => $ls,
            '_sales' => $os,
        ];
    }

    /**
     * Chart buckets between [from, to] business days.
     * @return list<array{start: int, end: int, label: string}>
     */
    private static function buckets(string $from, string $to, string $unit): array
    {
        [$start, $end] = self::bounds($from, $to);
        $out = [];
        if ($unit === 'hour') {
            for ($h = 0; $h < 24; $h++) {
                $out[] = ['start' => $start + $h * 3600, 'end' => $start + ($h + 1) * 3600, 'label' => sprintf('%02d:00', $h)];
            }
            return $out;
        }
        if ($unit === 'month') {
            $m = substr($from, 0, 7) . '-01';
            while ($m <= $to) {
                $next = Dates::monthStart($m, 1);
                [$a] = self::bounds(max($m, $from), $to);
                [$b] = self::bounds($next, $next);
                $out[] = ['start' => $a, 'end' => min($b, $end), 'label' => gmdate('M', strtotime($m . ' UTC'))];
                $m = $next;
            }
            return $out;
        }
        $step = $unit === 'day' ? 1 : 7;
        for ($d = $from; $d <= $to; $d = Dates::addDays($d, $step)) {
            [$a] = self::bounds($d, $d);
            $out[] = ['start' => $a, 'end' => min($a + $step * 86400, $end), 'label' => gmdate('d M', strtotime($d . ' UTC'))];
        }
        return $out;
    }

    // ------------------------------------------------------------------ targets

    /** The effective monthly target for a metric (that month's row, else the latest earlier one; 0 = none). */
    public static function target(int $agent, string $metric, string $period): float
    {
        return (float) (DB::value('SELECT target FROM sales_targets WHERE sales_agent_id = ? AND metric = ? AND period <= ? ORDER BY period DESC LIMIT 1',
            [$agent, $metric, $period]) ?: 0);
    }

    // ------------------------------------------------------------------ dashboard

    /** GET /api/sales/dashboard?preset=today|7d|30d|month|custom&from&to */
    public static function dashboard(Request $request, ?string $force = null): array
    {
        $agent = SalesService::agentId($request);
        CommissionService::releaseDue($request);
        [$from, $to, $label] = SalesService::range($request, '30d', $force);
        [$a, $b] = self::bounds($from, $to);
        $days = max(1, (int) round(($b - $a) / 86400));
        $sales = self::sales($agent, gmdate('Y-m-d H:i:s', $a - ($b - $a)), gmdate('Y-m-d H:i:s', $b));
        $leads = self::leads($agent, gmdate('Y-m-d H:i:s', $a - ($b - $a)), gmdate('Y-m-d H:i:s', $b));
        $cur = self::totals($sales, $leads, $a, $b);
        $prev = self::totals($sales, $leads, $a - ($b - $a), $a);
        $preset = $force ?? (string) $request->query('preset', '30d');
        $unit = $preset === 'today' ? 'hour' : ($days > 62 ? 'week' : 'day');
        $monthly = self::target($agent, 'revenue', substr($to, 0, 7));
        $target = $preset === 'month' ? $monthly : round($monthly * $days / 30 / 1000) * 1000;
        $pct = static fn (float $v) => $target > 0 ? (int) round($v / $target * 100) : 0;
        $pending = DB::first("SELECT COALESCE(SUM(amount - reversed_amount), 0) AS amt, COUNT(DISTINCT order_id) AS n FROM commissions
                               WHERE source_type = 'sales_agent' AND beneficiary_user_id = ? AND status = 'pending'", [$agent]) ?? [];
        $series = array_map(static function ($bk) use ($cur) {
            $os = array_filter($cur['_sales'], static fn ($o) => $o['at'] >= $bk['start'] && $o['at'] < $bk['end']);
            return [
                'label' => $bk['label'],
                'revenue' => round(array_sum(array_column($os, 'value')), 2),
                'orders' => count($os),
                'conversions' => count(array_filter($cur['_leads'], static fn ($l) => $l['stage'] === 3 && $l['at'] >= $bk['start'] && $l['at'] < $bk['end'])),
            ];
        }, self::buckets($from, $to, $unit));
        $today = Dates::today();
        $followUps = DB::all(
            "SELECT f.*, l.full_name, c.title AS course_title FROM sales_follow_ups f JOIN sales_leads l ON l.id = f.lead_id LEFT JOIN courses c ON c.id = l.course_id
              WHERE f.sales_agent_id = ? AND l.sales_agent_id = ? AND f.status <> 'cancelled' AND f.due_at BETWEEN ? AND ? ORDER BY f.due_at",
            [$agent, $agent, Dates::dayBoundUtc($today), Dates::dayBoundUtc($today, true)],
        );
        $recentLeads = DB::all('SELECT l.*, c.title AS course_title, c.price AS course_price, s.student_code FROM sales_leads l LEFT JOIN courses c ON c.id = l.course_id
                                  LEFT JOIN students s ON s.id = l.student_id WHERE l.sales_agent_id = ? AND l.deleted_at IS NULL ORDER BY l.created_at DESC, l.id DESC LIMIT 8', [$agent]);
        $recentIds = array_map('intval', array_column(DB::all('SELECT order_id FROM sales_orders WHERE sales_agent_id = ? ORDER BY created_at DESC, id DESC LIMIT 8', [$agent]), 'order_id'));
        return [
            'range' => ['label' => $label, 'granularity' => $unit, 'days' => $days],
            'kpis' => [
                'leads' => ['value' => $cur['leads'], 'change' => SalesService::change($cur['leads'], $prev['leads'])],
                'newLeads' => ['value' => $cur['newLeads'], 'change' => null],
                'customers' => ['value' => $cur['customers'], 'change' => SalesService::change($cur['customers'], $prev['customers'])],
                'sales' => ['value' => $cur['revenue'], 'change' => SalesService::change($cur['revenue'], $prev['revenue'])],
                'conversionRate' => ['value' => $cur['rate'], 'change' => $prev['leads'] ? round($cur['rate'] - $prev['rate'], 1) : null],
                'commission' => ['value' => $cur['commission'], 'change' => SalesService::change($cur['commission'], $prev['commission'])],
                'pendingCommission' => (float) $pending['amt'],
                'pendingOrders' => (int) $pending['n'],
                'targetAchievement' => ['value' => $pct($cur['revenue']), 'change' => $prev['revenue'] > 0 && $target > 0 ? $pct($cur['revenue']) - $pct($prev['revenue']) : null],
            ],
            'series' => $series,
            'funnel' => ['leads' => $cur['leads'], 'qualified' => $cur['qualified'], 'interested' => $cur['interested'], 'converted' => $cur['customers']],
            'target' => [
                'target' => $target, 'achieved' => $cur['revenue'], 'pct' => $pct($cur['revenue']), 'remaining' => max(0, round($target - $cur['revenue'], 2)),
                'label' => $target <= 0 ? 'No target set' : ($preset === 'month' || $days === 30 ? 'Monthly target' : "Target for {$days} day" . ($days === 1 ? '' : 's')),
            ],
            'recentLeads' => array_map([SalesLeadService::class, 'present'], $recentLeads),
            'recentSales' => SalesOrderService::forOrderIds($agent, $recentIds),
            'followUps' => array_map([SalesLeadService::class, 'presentFollowUp'], $followUps),
            'commissionRate' => (float) SalesService::rateOf($agent),
        ];
    }

    // ------------------------------------------------------------------ performance

    /** GET /api/sales/performance?preset=today|7d|30d|90d|year|custom&from&to */
    public static function performance(Request $request, ?int $agentId = null, ?string $force = null): array
    {
        $agent = $agentId ?? SalesService::agentId($request);
        [$from, $to, $label] = SalesService::range($request, '30d', $force);
        [$a, $b] = self::bounds($from, $to);
        $len = $b - $a;
        $days = max(1, (int) round($len / 86400));
        $sales = self::sales($agent);
        $leads = self::leads($agent, gmdate('Y-m-d H:i:s', $a - $len), gmdate('Y-m-d H:i:s', $b));
        $cur = self::totals($sales, $leads, $a, $b);
        $prev = self::totals($sales, $leads, $a - $len, $a);
        $preset = $force ?? (string) $request->query('preset', '30d');
        $unit = $preset === 'today' ? 'hour' : ($preset === 'year' || $days > 120 ? 'month' : ($days > 31 ? 'week' : 'day'));
        // A customer's first paid order is new business; anything after it is a repeat.
        $first = [];
        foreach ($sales as $o) {
            $first[$o['student']] ??= $o['id'];
        }
        $series = array_map(static function ($bk) use ($cur, $first) {
            $os = array_filter($cur['_sales'], static fn ($o) => $o['at'] >= $bk['start'] && $o['at'] < $bk['end']);
            $ls = array_filter($cur['_leads'], static fn ($l) => $l['at'] >= $bk['start'] && $l['at'] < $bk['end']);
            $customers = count(array_filter($ls, static fn ($l) => $l['stage'] === 3));
            return [
                'label' => $bk['label'],
                'revenue' => round(array_sum(array_column($os, 'value')), 2),
                'orders' => count($os),
                'repeatOrders' => count(array_filter($os, static fn ($o) => $first[$o['student']] !== $o['id'])),
                'leads' => count($ls),
                'customers' => $customers,
                'rate' => count($ls) ? round($customers / count($ls) * 100, 1) : null,
            ];
        }, self::buckets($from, $to, $unit));
        $titles = [];
        foreach (DB::all('SELECT id, title FROM courses') as $c) {
            $titles[(int) $c['id']] = $c['title'];
        }
        $courseIds = array_unique(array_merge(array_filter(array_column($cur['_leads'], 'course')), ...array_map(static fn ($o) => $o['courses'], $cur['_sales'] ?: [['courses' => []]])));
        $courses = [];
        foreach ($courseIds as $cid) {
            $ls = array_filter($cur['_leads'], static fn ($l) => $l['course'] === $cid);
            $os = array_filter($cur['_sales'], static fn ($o) => in_array($cid, $o['courses'], true));
            $customers = count(array_filter($ls, static fn ($l) => $l['stage'] === 3));
            $courses[] = [
                'course' => $titles[$cid] ?? 'Course',
                'leads' => count($ls), 'customers' => $customers, 'orders' => count($os),
                'revenue' => round(array_sum(array_column($os, 'value')), 2),
                'conversionRate' => count($ls) ? round($customers / count($ls) * 100, 1) : 0,
                'commission' => round(array_sum(array_column($os, 'commission')), 2),
            ];
        }
        usort($courses, static fn ($x, $y) => $y['revenue'] <=> $x['revenue'] ?: $y['leads'] <=> $x['leads']);
        $sourceOfLead = [];
        foreach (DB::all('SELECT id, source FROM sales_leads WHERE sales_agent_id = ?', [$agent]) as $l) {
            $sourceOfLead[(int) $l['id']] = in_array($l['source'], SalesService::SOURCES, true) ? $l['source'] : 'Other';
        }
        $sources = array_map(static function ($s) use ($cur, $sourceOfLead) {
            $ls = array_filter($cur['_leads'], static fn ($l) => $l['source'] === $s);
            $conv = count(array_filter($ls, static fn ($l) => $l['stage'] === 3));
            return [
                'source' => $s, 'leads' => count($ls), 'conversions' => $conv,
                'revenue' => round(array_sum(array_map(static fn ($o) => $o['leadId'] !== null && ($sourceOfLead[$o['leadId']] ?? null) === $s ? $o['value'] : 0, $cur['_sales'])), 2),
                'conversionRate' => count($ls) ? round($conv / count($ls) * 100, 1) : 0,
            ];
        }, SalesService::SOURCES);
        usort($sources, static fn ($x, $y) => $y['conversions'] <=> $x['conversions'] ?: $y['revenue'] <=> $x['revenue']);
        $kpi = static fn (float $c, float $p) => ['value' => $c, 'change' => SalesService::change($c, $p)];
        return [
            'range' => ['label' => $label, 'granularity' => $unit, 'days' => $days],
            'kpis' => [
                'revenue' => $kpi($cur['revenue'], $prev['revenue']),
                'orders' => $kpi($cur['orders'], $prev['orders']),
                'customers' => $kpi($cur['customers'], $prev['customers']),
                'conversionRate' => ['value' => $cur['rate'], 'change' => $prev['leads'] ? round($cur['rate'] - $prev['rate'], 1) : null],
                'averageOrderValue' => $kpi($cur['aov'], $prev['aov']),
                'commission' => $kpi($cur['commission'], $prev['commission']),
            ],
            'series' => $series,
            'funnel' => [
                ['stage' => 'Leads', 'value' => $cur['leads']],
                ['stage' => 'Contacted', 'value' => $cur['contacted']],
                ['stage' => 'Qualified', 'value' => $cur['qualified']],
                ['stage' => 'Interested', 'value' => $cur['interested']],
                ['stage' => 'Converted', 'value' => $cur['customers']],
            ],
            'courses' => $courses,
            'sources' => $sources,
        ];
    }

    // ------------------------------------------------------------------ targets

    /**
     * Revenue and orders (paid sales), new customers (first paid sale in the period) and the
     * lead-to-customer rate for [from, to).
     * @return array<string, float|int>
     */
    private static function metricStats(array $sales, array $leads, int $from, int $to): array
    {
        $os = array_filter($sales, static fn ($o) => $o['at'] >= $from && $o['at'] < $to);
        $first = [];
        foreach ($sales as $o) {
            $first[$o['student']] ??= $o['at'];
        }
        $ls = array_filter($leads, static fn ($l) => $l['at'] >= $from && $l['at'] < $to);
        $converted = count(array_filter($ls, static fn ($l) => $l['stage'] === 3));
        return [
            'revenue' => round(array_sum(array_column($os, 'value')), 2),
            'orders' => count($os),
            'customers' => count(array_filter($first, static fn ($at) => $at >= $from && $at < $to)),
            'conversions' => count($ls) ? round($converted / count($ls) * 100, 1) : 0.0,
            'leads' => count($ls),
            'converted' => $converted,
        ];
    }

    /** GET /api/sales/targets — this month against the targets, the daily pace and the last 12 months. */
    public static function targets(Request $request, ?int $agentId = null): array
    {
        $agent = $agentId ?? SalesService::agentId($request);
        $today = Dates::today();
        $start = Dates::monthStart($today);
        $next = Dates::monthStart($today, 1);
        $daysInMonth = (int) round((strtotime($next . ' UTC') - strtotime($start . ' UTC')) / 86400);
        $daysElapsed = (int) substr($today, 8, 2);
        $daysRemaining = $daysInMonth - $daysElapsed + 1;
        $sales = self::sales($agent);
        $leads = self::leads($agent);
        [$ms] = self::bounds($start, $start);
        [, $te] = self::bounds($today, $today);
        $period = substr($today, 0, 7);
        $month = self::metricStats($sales, $leads, $ms, $te);
        $goal = [];
        foreach (self::METRICS as $m) {
            $goal[$m] = self::target($agent, $m, $period);
        }
        $current = [];
        foreach (self::METRICS as $m) {
            $target = $goal[$m];
            $achieved = $month[$m];
            $rate = $m === 'conversions';
            $projected = $rate ? $achieved : round($achieved / max(1, $daysElapsed) * $daysInMonth, $m === 'revenue' ? 0 : 1);
            $remaining = max(0, round($target - $achieved, 1));
            $round = static fn (float $v) => $m === 'revenue' ? ceil($v / 500) * 500 : ceil($v * 10) / 10;
            $current[$m] = [
                'metric' => $m,
                'target' => $target,
                'achieved' => $achieved,
                'pct' => $target > 0 ? (int) round($achieved / $target * 100) : 0,
                'remaining' => $remaining,
                'projected' => $projected,
                'status' => $target <= 0 ? 'on_track' : ($achieved >= $target ? 'achieved' : ($projected >= $target ? 'on_track' : 'at_risk')),
                'requiredDaily' => $target <= 0 ? 0 : ($rate ? max(0, (int) ceil($target / 100 * $month['leads'] - $month['converted'])) : ($remaining > 0 ? $round($remaining / $daysRemaining) : 0)),
                'dailyAverage' => $rate ? $achieved : $round($achieved / max(1, $daysElapsed)),
            ];
        }
        $pace = [];
        foreach (self::METRICS as $m) {
            $points = [];
            for ($day = 1; $day <= $daysInMonth; $day++) {
                $d = Dates::addDays($start, $day - 1);
                [, $end] = self::bounds($d, $d);
                $points[] = [
                    'day' => $day,
                    'label' => gmdate('d M', strtotime($d . ' UTC')),
                    'actual' => $day <= $daysElapsed ? self::metricStats($sales, $leads, $ms, min($end, $te))[$m] : null,
                    'plan' => $m === 'conversions' ? $goal[$m] : round($goal[$m] * $day / $daysInMonth),
                ];
            }
            $pace[$m] = $points;
        }
        $history = array_fill_keys(self::METRICS, []);
        for ($k = 0; $k <= 12; $k++) {
            $mStart = Dates::monthStart($today, -$k);
            $mEnd = Dates::addDays(Dates::monthStart($mStart, 1), -1);
            $p = substr($mStart, 0, 7);
            [$fa] = self::bounds($mStart, $mStart);
            [, $fb] = self::bounds($mEnd, $mEnd);
            $stats = $k === 0 ? $month : self::metricStats($sales, $leads, $fa, $fb);
            foreach (self::METRICS as $m) {
                $target = $k === 0 ? $goal[$m] : self::target($agent, $m, $p);
                if ($target <= 0) {
                    continue; // only months that had a target
                }
                $history[$m][] = [
                    'key' => $p,
                    'period' => gmdate('F Y', strtotime($mStart . ' UTC')),
                    'current' => $k === 0,
                    'target' => $target,
                    'achieved' => $stats[$m],
                    'pct' => (int) round($stats[$m] / $target * 100),
                    'status' => $k === 0 ? $current[$m]['status'] : ($stats[$m] >= $target ? 'achieved' : 'missed'),
                ];
            }
        }
        return [
            'period' => [
                'label' => gmdate('F Y', strtotime($start . ' UTC')),
                'start' => AuthService::iso(Dates::dayBoundUtc($start)),
                'end' => AuthService::iso(Dates::dayBoundUtc(Dates::addDays($next, -1))),
                'daysInMonth' => $daysInMonth, 'daysElapsed' => $daysElapsed, 'daysRemaining' => $daysRemaining,
            ],
            'current' => $current,
            'pace' => $pace,
            'history' => $history,
        ];
    }

    /**
     * Staff metrics for one agent in [fromUtc, toUtc): leads, customers (converted leads created
     * then), paid sales, revenue and commission.
     * @return array{leads: int, customers: int, sales: int, revenue: float, commission: float}
     */
    public static function agentMetrics(int $agent, string $fromUtc, string $toUtc): array
    {
        $l = DB::first('SELECT COUNT(*) AS n, COALESCE(SUM(funnel_stage = 3), 0) AS c FROM sales_leads WHERE sales_agent_id = ? AND deleted_at IS NULL AND created_at >= ? AND created_at < ?',
            [$agent, $fromUtc, $toUtc]) ?? [];
        $o = DB::first(
            "SELECT COUNT(*) AS n, COALESCE(SUM(o.total - o.amount_refunded), 0) AS revenue,
                    COALESCE(SUM((SELECT COALESCE(SUM(c.amount - c.reversed_amount), 0) FROM commissions c WHERE c.order_id = o.id AND c.source_type = 'sales_agent' AND c.status IN ('pending','available','paid'))), 0) AS commission
               FROM orders o JOIN sales_orders so ON so.order_id = o.id
              WHERE so.sales_agent_id = ? AND o.status IN ('confirmed', 'completed') AND o.placed_at >= ? AND o.placed_at < ?",
            [$agent, $fromUtc, $toUtc],
        ) ?? [];
        return ['leads' => (int) $l['n'], 'customers' => (int) $l['c'], 'sales' => (int) $o['n'], 'revenue' => (float) $o['revenue'], 'commission' => (float) $o['commission']];
    }
}
