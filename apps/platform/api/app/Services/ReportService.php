<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Compare;
use App\Helpers\Period;
use App\Helpers\SqlParams;

/**
 * Read-only reports aggregated in SQL from the module tables. Nothing here writes business data.
 *
 * Money definitions (also in api/README.md):
 * - Paid (gross cash)  = payments of type 'payment' that succeeded (paid / partially_refunded /
 *                        refunded), on their paid_at date. Pending and failed payments never count.
 * - Refunds            = payments of type 'refund' with status 'paid', on their own date.
 * - Net revenue        = Paid − Refunds. An order's total is never treated as cash received.
 * - Order value        = total of orders placed (cancelled excluded) — booked, not cash.
 * - Commission         = stored commission snapshots: amount − reversed_amount for pending /
 *                        available / paid rows (cancelled and reversed count as 0).
 * - Loyalty points are never money.
 * Course figures split a multi-course order by each line's share of the order (order_items.total).
 */
final class ReportService
{
    public const TITLES = [
        'sales' => 'Sales Report', 'affiliates' => 'Affiliate Report', 'commissions' => 'Commission Report',
        'payouts' => 'Payout Report', 'loyalty' => 'Loyalty Report',
    ];

    public const CASH = "((p.type = 'payment' AND p.status IN ('paid', 'partially_refunded', 'refunded')) OR (p.type = 'refund' AND p.status = 'paid'))";
    public const CHANNEL_SQL = "(CASE WHEN so.id IS NOT NULL THEN 'sales_agent' WHEN o.affiliate_id IS NOT NULL THEN 'affiliate' ELSE 'direct' END)";
    public const CHANNEL_LABEL = ['direct' => 'Direct', 'affiliate' => 'Affiliate', 'sales_agent' => 'Sales agent'];
    /** Each order line's share of its order (multi-course orders split by line total). */
    public const ISHARE = '(SELECT oi.order_id, oi.course_id, CASE WHEN t.s > 0 THEN oi.total / t.s ELSE 1 / t.n END AS share
                              FROM order_items oi JOIN (SELECT order_id, SUM(total) AS s, COUNT(*) AS n FROM order_items GROUP BY order_id) t ON t.order_id = oi.order_id)';
    public const LIVE = "(CASE WHEN c.status IN ('pending', 'available', 'paid') THEN c.amount - c.reversed_amount ELSE 0 END)";
    public const ISSUED = "(t.type = 'earned' OR (t.type = 'adjusted' AND t.points > 0))";
    private const OPEN_PAYOUTS = "('pending', 'under_review', 'approved', 'processing')";
    public const METHODS = ['card' => 'Card', 'bank_transfer' => 'Bank transfer', 'jazzcash' => 'JazzCash', 'easypaisa' => 'Easypaisa', 'cash' => 'Cash'];

    private const PAGE_SIZES = [10, 25, 50, 100];

    // ================================================================== endpoints

    /** GET /api/reports/{type} — KPIs (with comparison), trend, breakdowns and the first page of each table. */
    public static function report(Request $request, string $type): array
    {
        $c = ReportContext::for($request, $type);
        return self::build($c, $type, true);
    }

    /** GET /api/reports/overview — headline, secondary KPI and a sparkline for every report this user may open. */
    public static function overview(Request $request): array
    {
        $c = ReportContext::for($request, 'overview');
        return array_map(static function (string $type) use ($c) {
            $r = self::build($c, $type, false);
            $stacked = (bool) array_filter($r['trend']['series'], static fn ($s) => isset($s['stack']));
            $key = $r['trend']['series'][0]['key'] ?? 'total';
            $spark = array_map(static fn ($d) => $stacked
                ? array_sum(array_map(static fn ($s) => (float) ($d[$s['key']] ?? 0), $r['trend']['series']))
                : (float) ($d[$key] ?? 0), $r['trend']['data']);
            return ['type' => $type, 'title' => $r['title'], 'headline' => $r['kpis'][0], 'secondary' => $r['kpis'][1], 'spark' => array_slice($spark, -12)];
        }, ReportContext::allowedTypes($request));
    }

    /** GET /api/reports/options — filter choices (owners only see what applies to them). */
    public static function options(Request $request): array
    {
        $types = ReportContext::allowedTypes($request);
        $staff = !in_array($request->user['role_slug'] ?? '', ['sales_agent', 'affiliate'], true);
        return [
            'types' => $types,
            'scope' => $staff ? 'staff' : (($request->user['role_slug'] ?? '') === 'sales_agent' ? 'agent' : 'affiliate'),
            'courses' => array_map(static fn ($r) => ['id' => (string) $r['id'], 'label' => $r['title']],
                DB::all("SELECT id, title FROM courses WHERE status <> 'archived' OR id IN (SELECT course_id FROM order_items) ORDER BY title")),
            'affiliates' => $staff ? array_map(static fn ($r) => ['id' => AffiliateService::number((int) $r['id']), 'label' => $r['full_name']],
                DB::all('SELECT a.id, u.full_name FROM affiliates a JOIN users u ON u.id = a.user_id WHERE a.approved_at IS NOT NULL ORDER BY u.full_name')) : [],
            'agents' => $staff ? array_map(static fn ($r) => ['id' => (string) $r['agent_code'], 'label' => $r['full_name']],
                DB::all("SELECT p.agent_code, u.full_name FROM sales_agent_profiles p JOIN users u ON u.id = p.user_id WHERE u.deleted_at IS NULL ORDER BY u.full_name")) : [],
            'statuses' => ReportContext::statuses(),
        ];
    }

    /** GET /api/reports/{type}/tables/{table} — one table, sorted and paginated on the server. */
    public static function table(Request $request, string $type, string $tableId): array
    {
        $c = ReportContext::for($request, $type);
        $def = self::tableDef($c, $type, $tableId);
        $size = (int) ($request->query('pageSize') ?? 10);
        if (!in_array($size, self::PAGE_SIZES, true)) {
            $size = 10;
        }
        $page = max(1, (int) ($request->query('page') ?? 1));
        return self::page($def, $page, $size, (string) ($request->query('sort') ?? ''), (string) ($request->query('dir') ?? ''));
    }

    // ================================================================== building

    /** @return array<string, mixed> */
    public static function build(ReportContext $c, string $type, bool $detail): array
    {
        $prev = $c->period->previous();
        $cur = self::kpis($c, $type, $c->period);
        $before = $prev ? self::kpis($c, $type, $prev) : null;
        $kpis = [];
        foreach ($cur as $i => $k) {
            $kpis[] = Compare::metric($k['label'], $k['value'], $before[$i]['value'] ?? null, $k['format'], $k['hint'], $k['invert'] ?? false);
        }
        return [
            'type' => $type,
            'title' => self::TITLES[$type],
            'period' => $c->period->label(),
            'range' => $c->period->toArray(),
            'previousPeriod' => $prev?->label(),
            'generatedAt' => gmdate('Y-m-d\TH:i:s\Z'),
            'scope' => $c->scope,
            'kpis' => $kpis,
            'trend' => self::trend($c, $type),
            'breakdowns' => $detail ? self::breakdowns($c, $type) : [],
            'tables' => $detail ? array_map(static fn (string $id) => self::firstPage($c, $type, $id), array_keys(self::tableDefs($c, $type))) : [],
            'unused' => self::unused($c, $type),
        ];
    }

    /** Filters a report ignores (the UI hides them). @return list<string> */
    private static function unused(ReportContext $c, string $type): array
    {
        $owner = $c->isStaff() ? [] : ['affiliate', 'agent'];
        $base = match ($type) {
            'affiliates' => ['agent'],
            'payouts' => ['course'],
            'loyalty' => ['course', 'affiliate', 'agent'],
            default => [],
        };
        return array_values(array_unique([...$base, ...$owner]));
    }

    // ------------------------------------------------------------------ KPIs

    /** @return list<array{label: string, value: string|int, format: string, hint: string, invert?: bool}> */
    private static function kpis(ReportContext $c, string $type, Period $p): array
    {
        return match ($type) {
            'sales' => self::salesKpis($c, $p),
            'affiliates' => self::affiliateKpis($c, $p),
            'commissions' => self::commissionKpis($c, $p),
            'payouts' => self::payoutKpis($c, $p),
            'loyalty' => self::loyaltyKpis($c, $p),
        };
    }

    private static function salesKpis(ReportContext $c, Period $p): array
    {
        $cash = self::cashTotals($c, $p, ['orderStatus' => true]);
        $booked = self::booked($c, $p);
        $avg = $cash['orders'] > 0 ? bcdiv($cash['paid'], (string) $cash['orders'], 2) : '0';
        return [
            ['label' => 'Net Revenue', 'value' => $cash['net'], 'format' => 'currency', 'hint' => 'Payments received minus refunds'],
            ['label' => 'Paid Orders', 'value' => $cash['orders'], 'format' => 'number', 'hint' => "{$booked['count']} orders placed"],
            ['label' => 'Average Order', 'value' => $avg, 'format' => 'currency', 'hint' => 'Paid per order with a payment'],
            ['label' => 'Refunds', 'value' => $cash['refunded'], 'format' => 'currency', 'hint' => "{$cash['refund_orders']} refunded orders", 'invert' => true],
            ['label' => 'Gross Paid', 'value' => $cash['paid'], 'format' => 'currency', 'hint' => 'Successful payments only (pending / failed excluded)'],
            ['label' => 'Order Value', 'value' => $booked['value'], 'format' => 'currency', 'hint' => 'Total of orders placed — booked, not cash'],
        ];
    }

    private static function affiliateKpis(ReportContext $c, Period $p): array
    {
        $cash = self::cashTotals($c, $p, ['affiliate' => true]);
        $b = new SqlParams();
        $w = self::commissionConds($c, $b, false);
        $w[] = "c.source_type = 'affiliate'";
        if ($c->status !== null) {
            $w[] = 'EXISTS (SELECT 1 FROM affiliates fa WHERE fa.id = c.affiliate_id AND fa.status = ' . $b->add($c->status) . ')';
        }
        $w[] = $p->sql('c.earned_at', $b);
        $commission = (string) DB::value('SELECT ROUND(COALESCE(SUM(' . self::LIVE . '), 0), 2) FROM commissions c WHERE ' . implode(' AND ', $w), $b->all());
        $b2 = new SqlParams();
        $aw = ["a.status = 'active'"];
        if ($c->affiliateId !== null) {
            $aw[] = 'a.id = ' . $b2->add($c->affiliateId);
        }
        $active = (int) DB::value('SELECT COUNT(*) FROM affiliates a WHERE ' . implode(' AND ', $aw), $b2->all());
        return [
            ['label' => 'Referred Revenue', 'value' => $cash['net'], 'format' => 'currency', 'hint' => 'Net cash from affiliate-attributed orders'],
            ['label' => 'Referred Orders', 'value' => $cash['orders'], 'format' => 'number', 'hint' => "{$cash['customers']} customers"],
            ['label' => 'Affiliate Commission', 'value' => $commission, 'format' => 'currency',
                'hint' => bccomp($cash['net'], '0', 2) > 0 ? Compare::pct($commission, $cash['net']) . '% of referred revenue' : 'Earned in the period'],
            ['label' => 'Selling Affiliates', 'value' => $cash['affiliates'], 'format' => 'number', 'hint' => "of {$active} active"],
        ];
    }

    private static function commissionKpis(ReportContext $c, Period $p): array
    {
        $b = new SqlParams();
        $w = self::commissionConds($c, $b, true);
        $w[] = $p->sql('c.earned_at', $b);
        $r = DB::first(
            'SELECT ROUND(COALESCE(SUM(' . self::LIVE . "), 0), 2) AS total, COALESCE(SUM(c.status IN ('pending', 'available', 'paid')), 0) AS n,
                    ROUND(COALESCE(SUM(CASE WHEN c.status = 'pending' THEN c.amount - c.reversed_amount END), 0), 2) AS pending,
                    COALESCE(SUM(c.status = 'pending'), 0) AS pending_n,
                    ROUND(COALESCE(SUM(CASE WHEN c.status = 'available' THEN c.amount - c.reversed_amount END), 0), 2) AS available,
                    COALESCE(SUM(c.status = 'available'), 0) AS available_n,
                    ROUND(COALESCE(SUM(CASE WHEN c.status = 'paid' THEN c.amount - c.reversed_amount END), 0), 2) AS paid,
                    COALESCE(SUM(c.status = 'paid'), 0) AS paid_n
               FROM commissions c WHERE " . implode(' AND ', $w),
            $b->all(),
        ) ?? [];
        return [
            ['label' => 'Total Commission', 'value' => (string) $r['total'], 'format' => 'currency', 'hint' => "{$r['n']} commissions · cancelled / reversed excluded"],
            ['label' => 'Pending', 'value' => (string) $r['pending'], 'format' => 'currency', 'hint' => "{$r['pending_n']} in the validation period"],
            ['label' => 'Available', 'value' => (string) $r['available'], 'format' => 'currency', 'hint' => "{$r['available_n']} validated, in wallets"],
            ['label' => 'Paid', 'value' => (string) $r['paid'], 'format' => 'currency', 'hint' => "{$r['paid_n']} marked paid"],
        ];
    }

    private static function payoutKpis(ReportContext $c, Period $p): array
    {
        $b = new SqlParams();
        $w = self::payoutConds($c, $b, true);
        $w[] = $p->sql('COALESCE(pr.paid_at, pr.requested_at)', $b);
        $r = DB::first(
            "SELECT ROUND(COALESCE(SUM(CASE WHEN pr.status = 'paid' THEN pr.amount END), 0), 2) AS paid, COALESCE(SUM(pr.status = 'paid'), 0) AS paid_n,
                    ROUND(COALESCE(SUM(CASE WHEN pr.status IN " . self::OPEN_PAYOUTS . ' THEN pr.amount END), 0), 2) AS open, COALESCE(SUM(pr.status IN ' . self::OPEN_PAYOUTS . "), 0) AS open_n,
                    COUNT(DISTINCT CASE WHEN pr.status = 'paid' THEN pr.wallet_id END) AS recipients
               FROM payout_requests pr WHERE " . implode(' AND ', $w),
            $b->all(),
        ) ?? [];
        $n = (int) $r['paid_n'];
        return [
            ['label' => 'Total Paid', 'value' => (string) $r['paid'], 'format' => 'currency', 'hint' => "{$n} payouts paid"],
            ['label' => 'In Progress', 'value' => (string) $r['open'], 'format' => 'currency', 'hint' => "{$r['open_n']} payouts not yet paid"],
            ['label' => 'Recipients Paid', 'value' => (int) $r['recipients'], 'format' => 'number', 'hint' => $c->isStaff() ? 'Affiliates and sales agents' : 'Payouts to you'],
            ['label' => 'Average Payout', 'value' => $n > 0 ? bcdiv((string) $r['paid'], (string) $n, 2) : '0', 'format' => 'currency', 'hint' => 'Per paid payout'],
        ];
    }

    private static function loyaltyKpis(ReportContext $c, Period $p): array
    {
        $b = new SqlParams();
        $t = DB::first('SELECT COALESCE(SUM(CASE WHEN ' . self::ISSUED . ' THEN t.points END), 0) AS issued, COALESCE(SUM(' . self::ISSUED . '), 0) AS events,
                               COUNT(DISTINCT t.user_id) AS members
                          FROM loyalty_transactions t WHERE ' . $p->sql('t.created_at', $b), $b->all()) ?? [];
        $b = new SqlParams();
        $w = [$p->sql('x.requested_at', $b)];
        if ($c->status !== null) {
            $w[] = 'x.status = ' . $b->add($c->status);
        }
        $r = DB::first("SELECT COALESCE(SUM(CASE WHEN x.status IN ('approved', 'completed') THEN x.points END), 0) AS redeemed,
                               COALESCE(SUM(x.status IN ('approved', 'completed')), 0) AS claimed, COUNT(*) AS n, COALESCE(SUM(x.status = 'pending'), 0) AS pending
                          FROM loyalty_redemptions x WHERE " . implode(' AND ', $w), $b->all()) ?? [];
        return [
            ['label' => 'Points Issued', 'value' => (int) $t['issued'], 'format' => 'points', 'hint' => "{$t['events']} earning events"],
            ['label' => 'Points Redeemed', 'value' => (int) $r['redeemed'], 'format' => 'points', 'hint' => "{$r['claimed']} rewards claimed"],
            ['label' => 'Redemptions', 'value' => (int) $r['n'], 'format' => 'number', 'hint' => "{$r['pending']} pending"],
            ['label' => 'Active Members', 'value' => (int) $t['members'], 'format' => 'number', 'hint' => 'With points activity in the period'],
        ];
    }

    // ------------------------------------------------------------------ trend

    private static function trend(ReportContext $c, string $type): array
    {
        $buckets = $c->period->buckets();
        $labels = array_column($buckets, 'label');
        $series = static fn (array $defs) => array_map(static fn ($d) => array_filter(['key' => $d[0], 'label' => $d[1], 'color' => $d[2], 'stack' => $d[3] ?? null]), $defs);
        $rows = static function (array $columns) use ($labels) {
            $out = [];
            foreach ($labels as $i => $label) {
                $row = ['label' => $label];
                foreach ($columns as $key => [$values, $int]) {
                    $row[$key] = $int ? (int) $values[$i] : round((float) $values[$i], 2);
                }
                $out[] = $row;
            }
            return $out;
        };
        switch ($type) {
            case 'sales':
                $byDay = self::cash($c, $c->period, Period::daySql('p.paid_at'), ['orderStatus' => true]);
                return [
                    'title' => 'Revenue', 'description' => 'Net revenue and refunds, by payment date', 'format' => 'currency',
                    'series' => $series([['revenue', 'Net revenue', 'var(--color-chart-1)'], ['refunds', 'Refunds', 'var(--color-chart-4)']]),
                    'data' => $rows([
                        'revenue' => [Period::fill(array_map(static fn ($r) => $r['net'], $byDay), $buckets), false],
                        'refunds' => [Period::fill(array_map(static fn ($r) => $r['refunded'], $byDay), $buckets), false],
                    ]),
                ];
            case 'affiliates':
                $byDay = self::cash($c, $c->period, Period::daySql('p.paid_at'), ['affiliate' => true]);
                $b = new SqlParams();
                $w = self::commissionConds($c, $b, false);
                $w[] = "c.source_type = 'affiliate'";
                if ($c->status !== null) {
                    $w[] = 'EXISTS (SELECT 1 FROM affiliates fa WHERE fa.id = c.affiliate_id AND fa.status = ' . $b->add($c->status) . ')';
                }
                $w[] = $c->period->sql('c.earned_at', $b);
                $com = self::pairs('SELECT ' . Period::daySql('c.earned_at') . ' AS k, SUM(' . self::LIVE . ') AS v FROM commissions c WHERE ' . implode(' AND ', $w) . ' GROUP BY k', $b);
                return [
                    'title' => 'Referred revenue', 'description' => 'Net revenue from affiliate orders and the commission it earned', 'format' => 'currency',
                    'series' => $series([['revenue', 'Referred revenue', 'var(--color-chart-5)'], ['commission', 'Commission', 'var(--color-chart-2)']]),
                    'data' => $rows([
                        'revenue' => [Period::fill(array_map(static fn ($r) => $r['net'], $byDay), $buckets), false],
                        'commission' => [Period::fill($com, $buckets), false],
                    ]),
                ];
            case 'commissions':
                $b = new SqlParams();
                $w = self::commissionConds($c, $b, true);
                $w[] = $c->period->sql('c.earned_at', $b);
                $sql = 'SELECT ' . Period::daySql('c.earned_at') . ' AS k, SUM(CASE WHEN c.source_type = %s THEN ' . self::LIVE . ' ELSE 0 END) AS v FROM commissions c WHERE ' . implode(' AND ', $w) . ' GROUP BY k';
                return [
                    'title' => 'Commission earned', 'description' => 'By recipient type, on the date each commission was earned', 'format' => 'currency',
                    'series' => $series([['affiliate', 'Affiliates', 'var(--color-chart-5)', 'a'], ['agent', 'Sales agents', 'var(--color-chart-2)', 'a']]),
                    'data' => $rows([
                        'affiliate' => [Period::fill(self::pairs(sprintf($sql, "'affiliate'"), $b), $buckets), false],
                        'agent' => [Period::fill(self::pairs(sprintf($sql, "'sales_agent'"), $b), $buckets), false],
                    ]),
                ];
            case 'payouts':
                $b = new SqlParams();
                $w = self::payoutConds($c, $b, false);
                $w[] = "pr.status = 'paid'";
                $w[] = $c->period->sql('pr.paid_at', $b);
                $sql = 'SELECT ' . Period::daySql('pr.paid_at') . ' AS k, SUM(CASE WHEN pr.owner_type = %s THEN pr.amount ELSE 0 END) AS v FROM payout_requests pr WHERE ' . implode(' AND ', $w) . ' GROUP BY k';
                return [
                    'title' => 'Money paid out', 'description' => 'Paid payouts by recipient type', 'format' => 'currency',
                    'series' => $series([['affiliate', 'Affiliates', 'var(--color-chart-5)', 'a'], ['agent', 'Sales agents', 'var(--color-chart-2)', 'a']]),
                    'data' => $rows([
                        'affiliate' => [Period::fill(self::pairs(sprintf($sql, "'affiliate'"), $b), $buckets), false],
                        'agent' => [Period::fill(self::pairs(sprintf($sql, "'sales_agent'"), $b), $buckets), false],
                    ]),
                ];
            default: // loyalty
                $b = new SqlParams();
                $issued = self::pairs('SELECT ' . Period::daySql('t.created_at') . ' AS k, SUM(t.points) AS v FROM loyalty_transactions t WHERE ' . self::ISSUED . ' AND ' . $c->period->sql('t.created_at', $b) . ' GROUP BY k', $b);
                $b = new SqlParams();
                $redeemed = self::pairs('SELECT ' . Period::daySql('x.requested_at') . " AS k, SUM(x.points) AS v FROM loyalty_redemptions x WHERE x.status IN ('approved', 'completed') AND " . $c->period->sql('x.requested_at', $b) . ' GROUP BY k', $b);
                return [
                    'title' => 'Points issued and redeemed', 'description' => 'Earning vs rewards claimed', 'format' => 'points',
                    'series' => $series([['issued', 'Issued', 'var(--color-chart-3)'], ['redeemed', 'Redeemed', 'var(--color-chart-1)']]),
                    'data' => $rows(['issued' => [Period::fill($issued, $buckets, 0), true], 'redeemed' => [Period::fill($redeemed, $buckets, 0), true]]),
                ];
        }
    }

    // ------------------------------------------------------------------ breakdowns

    private static function breakdowns(ReportContext $c, string $type): array
    {
        $p = $c->period;
        $bd = static fn (string $title, string $desc, string $format, array $items) => ['title' => $title, 'description' => $desc, 'format' => $format, 'items' => $items];
        switch ($type) {
            case 'sales':
                $courses = self::courseNames();
                return [
                    $bd('Revenue by channel', 'Where paid orders came from (each order counted once)', 'currency',
                        self::top(self::labelled(self::cash($c, $p, self::CHANNEL_SQL, ['orderStatus' => true]), 'net', self::CHANNEL_LABEL))),
                    $bd('Revenue by course', 'Top courses by net revenue', 'currency',
                        self::top(self::labelled(self::cash($c, $p, 'ish.course_id', ['orderStatus' => true, 'byCourse' => true]), 'net', $courses))),
                    $bd('Payment methods', 'Net revenue by method', 'currency',
                        self::top(self::labelled(self::cash($c, $p, 'p.method', ['orderStatus' => true]), 'net', self::METHODS))),
                ];
            case 'affiliates':
                $names = self::pairs('SELECT a.id AS k, u.full_name AS v FROM affiliates a JOIN users u ON u.id = a.user_id', new SqlParams());
                $byCourse = self::cash($c, $p, 'ish.course_id', ['affiliate' => true, 'byCourse' => true]);
                return [
                    $bd('Top affiliates', 'By referred net revenue', 'currency', self::top(self::labelled(self::cash($c, $p, 'o.affiliate_id', ['affiliate' => true]), 'net', $names))),
                    $bd('Courses sold by affiliates', 'Orders with a payment, by course', 'number', self::top(self::labelled($byCourse, 'orders', self::courseNames()))),
                ];
            case 'commissions':
                $b = new SqlParams();
                $w = self::commissionConds($c, $b, true);
                $w[] = $p->sql('c.earned_at', $b);
                $where = implode(' AND ', $w);
                $status = self::pairs("SELECT c.status AS k, SUM(CASE WHEN c.status IN ('pending', 'available', 'paid') THEN c.amount - c.reversed_amount ELSE c.amount END) AS v FROM commissions c WHERE {$where} GROUP BY c.status", $b);
                $course = self::pairs('SELECT c.course_id AS k, SUM(' . self::LIVE . ") AS v FROM commissions c WHERE {$where} GROUP BY c.course_id", $b);
                $labels = array_column(ReportContext::statuses()['commissions'], 'label', 'id');
                return [
                    $bd('By status', 'Commission amount in each status (void rows at their original amount)', 'currency', self::top(self::relabel($status, $labels))),
                    $bd('By course', 'Commission earned per course', 'currency', self::top(self::relabel($course, self::courseNames()))),
                ];
            case 'payouts':
                $b = new SqlParams();
                $w = self::payoutConds($c, $b, true);
                $w[] = $p->sql('COALESCE(pr.paid_at, pr.requested_at)', $b);
                $where = implode(' AND ', $w);
                $methods = self::pairs("SELECT pr.method AS k, SUM(pr.amount) AS v FROM payout_requests pr WHERE {$where} AND pr.status = 'paid' GROUP BY pr.method", $b);
                $status = self::pairs("SELECT pr.status AS k, SUM(pr.amount) AS v FROM payout_requests pr WHERE {$where} GROUP BY pr.status", $b);
                return [
                    $bd('By method', 'Paid payouts', 'currency', self::top(self::relabel($methods, self::METHODS))),
                    $bd('By status', 'All payouts in the period', 'currency', self::top(self::relabel($status, array_column(ReportContext::statuses()['payouts'], 'label', 'id')))),
                ];
            default:
                $b = new SqlParams();
                $sources = self::pairs('SELECT t.source AS k, SUM(t.points) AS v FROM loyalty_transactions t WHERE ' . self::ISSUED . ' AND ' . $p->sql('t.created_at', $b) . ' GROUP BY t.source', $b);
                $tiers = self::pairs('SELECT a.tier AS k, COUNT(*) AS v FROM loyalty_accounts a JOIN students s ON s.user_id = a.user_id WHERE s.deleted_at IS NULL GROUP BY a.tier', new SqlParams());
                return [
                    $bd('Points by source', 'Where issued points came from', 'points', self::top(self::relabel($sources, self::LOYALTY_SOURCES), true)),
                    $bd('Members by tier', 'Current tier of every member', 'number',
                        array_map(static fn ($t) => ['label' => $t, 'value' => (int) ($tiers[$t] ?? 0)], array_keys(LoyaltyService::TIERS))),
                ];
        }
    }

    private const LOYALTY_SOURCES = [
        'order' => 'Course purchase', 'purchase' => 'Course purchase', 'completion' => 'Course completion',
        'enrollment_completed' => 'Course completion', 'welcome' => 'Welcome bonus', 'registration' => 'Welcome bonus',
        'adjustment' => 'Admin adjustment', 'manual' => 'Admin adjustment', 'admin' => 'Admin adjustment',
    ];

    // ------------------------------------------------------------------ tables

    /** @return array<string, array<string, mixed>> table id → definition */
    private static function tableDefs(ReportContext $c, string $type): array
    {
        $p = $c->period;
        $col = static fn (string $key, string $label, array $extra = []) => ['key' => $key, 'label' => $label] + $extra;
        $money = ['format' => 'currency', 'align' => 'right'];
        $num = ['format' => 'number', 'align' => 'right'];
        $pct = ['format' => 'percent', 'align' => 'right'];
        $pts = ['format' => 'points', 'align' => 'right'];
        $owner = static fn (string $table) => "CASE WHEN {$table}.owner_type = 'affiliate' THEN " . self::code('AFF-', "{$table}.affiliate_id", 4)
            . " ELSE COALESCE(sp.agent_code, " . self::code('AGT-', "{$table}.user_id", 4) . ') END';
        switch ($type) {
            case 'sales':
                $totalNet = self::cashTotals($c, $p, ['orderStatus' => true])['net'];
                return [
                    'courses' => [
                        'id' => 'courses', 'title' => 'Sales by course', 'description' => 'Payments in the period, split by course', 'sort' => 'net',
                        'columns' => [$col('course', 'Course', ['link' => 'course', 'linkId' => 'courseId']), $col('orders', 'Orders', $num), $col('gross', 'Gross', $money),
                            $col('refunds', 'Refunds', $money), $col('net', 'Net revenue', $money), $col('share', 'Share', $pct)],
                        'sortAlias' => ['share' => 'net'],
                        'post' => static fn (array $r) => $r + ['share' => Compare::pct((string) $r['net'], $totalNet)],
                        'sql' => static function (SqlParams $b) use ($c, $p) {
                            $join = 'JOIN ' . self::ISHARE . ' ish ON ish.order_id = o.id' . ($c->courseId !== null ? ' AND ish.course_id = ' . $b->add($c->courseId) : '');
                            $w = self::orderConds($c, $b, true, false);
                            $w[] = self::CASH;
                            $w[] = $p->sql('p.paid_at', $b);
                            return "SELECT CAST(ish.course_id AS CHAR) AS courseId, MAX(cr.title) AS course,
                                           COUNT(DISTINCT CASE WHEN p.type = 'payment' THEN p.order_id END) AS orders,
                                           ROUND(COALESCE(SUM(CASE WHEN p.type = 'payment' THEN p.amount * ish.share END), 0), 2) AS gross,
                                           ROUND(COALESCE(SUM(CASE WHEN p.type = 'refund' THEN p.amount * ish.share END), 0), 2) AS refunds,
                                           ROUND(COALESCE(SUM(CASE WHEN p.type = 'payment' THEN p.amount * ish.share ELSE -p.amount * ish.share END), 0), 2) AS net
                                      FROM payments p JOIN orders o ON o.id = p.order_id LEFT JOIN sales_orders so ON so.order_id = o.id
                                      {$join} JOIN courses cr ON cr.id = ish.course_id
                                     WHERE " . implode(' AND ', $w) . ' GROUP BY ish.course_id';
                        },
                    ],
                    'orders' => [
                        'id' => 'orders', 'title' => 'Orders', 'description' => 'Every order placed in the period', 'sort' => 'date',
                        'columns' => [$col('id', 'Order', ['link' => 'order']), $col('date', 'Date', ['format' => 'date']), $col('student', 'Student', ['link' => 'student', 'linkId' => 'studentId']),
                            $col('course', 'Course', ['link' => 'course', 'linkId' => 'courseId']), $col('channel', 'Channel', ['sub' => 'partner']), $col('method', 'Method'),
                            $col('amount', 'Amount', $money), $col('paid', 'Paid', $money), $col('status', 'Status', ['format' => 'status'])],
                        'post' => static fn (array $r) => array_merge($r, [
                            'course' => (int) $r['items'] > 1 ? "{$r['course']} +" . ((int) $r['items'] - 1) : $r['course'],
                            'method' => self::METHODS[$r['method'] ?? ''] ?? '—',
                        ]),
                        'sql' => static function (SqlParams $b) use ($c, $p) {
                            $w = self::orderConds($c, $b, true, true);
                            $w[] = $p->sql('o.placed_at', $b);
                            return "SELECT o.order_number AS id, o.placed_at AS date, s.full_name AS student, s.student_code AS studentId,
                                           (SELECT cr.title FROM order_items oi JOIN courses cr ON cr.id = oi.course_id WHERE oi.order_id = o.id ORDER BY oi.id LIMIT 1) AS course,
                                           (SELECT CAST(oi.course_id AS CHAR) FROM order_items oi WHERE oi.order_id = o.id ORDER BY oi.id LIMIT 1) AS courseId,
                                           (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) AS items,
                                           CASE WHEN so.id IS NOT NULL THEN 'Sales agent' WHEN o.affiliate_id IS NOT NULL THEN 'Affiliate' ELSE 'Direct' END AS channel,
                                           COALESCE(au.full_name, ag.full_name, '') AS partner, o.payment_method AS method,
                                           o.total AS amount, o.amount_paid AS paid, o.status AS status
                                      FROM orders o LEFT JOIN sales_orders so ON so.order_id = o.id JOIN students s ON s.id = o.student_id
                                      LEFT JOIN affiliates a ON a.id = o.affiliate_id LEFT JOIN users au ON au.id = a.user_id
                                      LEFT JOIN users ag ON ag.id = so.sales_agent_id
                                     WHERE " . implode(' AND ', $w);
                        },
                    ],
                ];
            case 'affiliates':
                $totalNet = self::cashTotals($c, $p, ['affiliate' => true])['net'];
                return [
                    'affiliates' => [
                        'id' => 'affiliates', 'title' => 'Affiliate performance', 'description' => $c->isStaff() ? 'Every affiliate matching the filters' : 'Your referrals in the period', 'sort' => 'revenue',
                        'columns' => [$col('affiliate', 'Affiliate', ['link' => 'affiliate', 'linkId' => 'affiliateId']), $col('status', 'Status', ['format' => 'status']),
                            $col('orders', 'Orders', $num), $col('revenue', 'Revenue', $money), $col('commission', 'Commission', $money),
                            $col('rate', 'Rate', $pct), $col('share', 'Share', $pct), $col('last', 'Last sale', ['format' => 'date'])],
                        'sortAlias' => ['share' => 'revenue'],
                        'post' => static fn (array $r) => $r + ['share' => Compare::pct((string) $r['revenue'], $totalNet)],
                        'sql' => static function (SqlParams $b) use ($c, $p) {
                            $share = $c->courseId !== null ? 'ish.share' : '1';
                            $join = $c->courseId !== null ? 'JOIN ' . self::ISHARE . ' ish ON ish.order_id = o.id AND ish.course_id = ' . $b->add($c->courseId) : '';
                            $cashWhere = [self::CASH, 'o.affiliate_id IS NOT NULL', $p->sql('p.paid_at', $b)];
                            $comWhere = ["c.source_type = 'affiliate'", $p->sql('c.earned_at', $b)];
                            if ($c->courseId !== null) {
                                $comWhere[] = 'c.course_id = ' . $b->add($c->courseId);
                            }
                            $outer = [];
                            if ($c->affiliateId !== null) {
                                $outer[] = 'a.id = ' . $b->add($c->affiliateId);
                            }
                            if ($c->status !== null) {
                                $outer[] = 'a.status = ' . $b->add($c->status);
                            }
                            return 'SELECT ' . self::code('AFF-', 'a.id', 4) . " AS affiliateId, u.full_name AS affiliate, a.status AS status,
                                           COALESCE(r.orders, 0) AS orders, COALESCE(r.net, 0) AS revenue, COALESCE(cm.amt, 0) AS commission,
                                           ROUND(COALESCE(100 * cm.amt / NULLIF(r.net, 0), 0), 1) AS rate, r.last AS last
                                      FROM affiliates a JOIN users u ON u.id = a.user_id
                                      LEFT JOIN (SELECT o.affiliate_id, COUNT(DISTINCT CASE WHEN p.type = 'payment' THEN p.order_id END) AS orders,
                                                        ROUND(SUM(CASE WHEN p.type = 'payment' THEN p.amount * {$share} ELSE -p.amount * {$share} END), 2) AS net,
                                                        MAX(CASE WHEN p.type = 'payment' THEN p.paid_at END) AS last
                                                   FROM payments p JOIN orders o ON o.id = p.order_id {$join}
                                                  WHERE " . implode(' AND ', $cashWhere) . ' GROUP BY o.affiliate_id) r ON r.affiliate_id = a.id
                                      LEFT JOIN (SELECT c.affiliate_id, ROUND(SUM(' . self::LIVE . '), 2) AS amt FROM commissions c
                                                  WHERE ' . implode(' AND ', $comWhere) . ' GROUP BY c.affiliate_id) cm ON cm.affiliate_id = a.id
                                     WHERE ' . ($outer ? implode(' AND ', $outer) : '1 = 1');
                        },
                    ],
                ];
            case 'commissions':
                $recipient = "CASE WHEN c.source_type = 'affiliate' THEN " . self::code('AFF-', 'c.affiliate_id', 4) . ' ELSE COALESCE(MAX(sp.agent_code), ' . self::code('AGT-', 'c.beneficiary_user_id', 4) . ') END';
                $recipientRow = "CASE WHEN c.source_type = 'affiliate' THEN " . self::code('AFF-', 'c.affiliate_id', 4) . ' ELSE COALESCE(sp.agent_code, ' . self::code('AGT-', 'c.beneficiary_user_id', 4) . ') END';
                $where = static function (SqlParams $b) use ($c, $p) {
                    $w = self::commissionConds($c, $b, true);
                    $w[] = $p->sql('c.earned_at', $b);
                    return implode(' AND ', $w);
                };
                return [
                    'recipients' => [
                        'id' => 'recipients', 'title' => 'By recipient', 'description' => 'Affiliates and sales agents', 'sort' => 'amount',
                        'columns' => [$col('recipient', 'Recipient', ['link' => 'partner', 'linkId' => 'recipientId', 'sub' => 'type']), $col('count', 'Commissions', $num),
                            $col('amount', 'Total', $money), $col('pending', 'Pending', $money), $col('available', 'Available', $money), $col('paid', 'Paid', $money)],
                        'sql' => static fn (SqlParams $b) => "SELECT {$recipient} AS recipientId, MAX(u.full_name) AS recipient,
                                           CASE WHEN c.source_type = 'affiliate' THEN 'Affiliate' ELSE 'Sales agent' END AS type,
                                           COALESCE(SUM(c.status IN ('pending', 'available', 'paid')), 0) AS count,
                                           ROUND(COALESCE(SUM(" . self::LIVE . "), 0), 2) AS amount,
                                           ROUND(COALESCE(SUM(CASE WHEN c.status = 'pending' THEN c.amount - c.reversed_amount END), 0), 2) AS pending,
                                           ROUND(COALESCE(SUM(CASE WHEN c.status = 'available' THEN c.amount - c.reversed_amount END), 0), 2) AS available,
                                           ROUND(COALESCE(SUM(CASE WHEN c.status = 'paid' THEN c.amount - c.reversed_amount END), 0), 2) AS paid
                                      FROM commissions c JOIN users u ON u.id = c.beneficiary_user_id LEFT JOIN sales_agent_profiles sp ON sp.user_id = c.beneficiary_user_id
                                     WHERE {$where($b)} GROUP BY c.source_type, c.affiliate_id, c.beneficiary_user_id",
                    ],
                    'commissions' => [
                        'id' => 'commissions', 'title' => 'Commissions', 'description' => 'Each commission earned in the period', 'sort' => 'date',
                        'columns' => [$col('id', 'Commission', ['link' => 'commission']), $col('date', 'Date', ['format' => 'date']),
                            $col('recipient', 'Recipient', ['link' => 'partner', 'linkId' => 'recipientId', 'sub' => 'type']), $col('order', 'Order', ['link' => 'order']),
                            $col('course', 'Course'), $col('amount', 'Amount', $money), $col('status', 'Status', ['format' => 'status'])],
                        'sql' => static fn (SqlParams $b) => 'SELECT ' . self::code('COM-', 'c.id', 6) . " AS id, c.earned_at AS date, u.full_name AS recipient, {$recipientRow} AS recipientId,
                                           CASE WHEN c.source_type = 'affiliate' THEN 'Affiliate' ELSE 'Sales agent' END AS type,
                                           o.order_number AS `order`, cr.title AS course,
                                           CASE WHEN c.status IN ('pending', 'available', 'paid') THEN c.amount - c.reversed_amount ELSE c.amount END AS amount, c.status AS status
                                      FROM commissions c JOIN users u ON u.id = c.beneficiary_user_id JOIN orders o ON o.id = c.order_id
                                      LEFT JOIN courses cr ON cr.id = c.course_id LEFT JOIN sales_agent_profiles sp ON sp.user_id = c.beneficiary_user_id
                                     WHERE {$where($b)}",
                    ],
                ];
            case 'payouts':
                return [
                    'payouts' => [
                        'id' => 'payouts', 'title' => 'Payouts', 'description' => 'Every payout requested or paid in the period', 'sort' => 'date',
                        'columns' => [$col('id', 'Payout', ['link' => 'payout']), $col('date', 'Date', ['format' => 'date']),
                            $col('recipient', 'Recipient', ['link' => 'partner', 'linkId' => 'recipientId', 'sub' => 'role']), $col('method', 'Method', ['sub' => 'account']),
                            $col('amount', 'Amount', $money), $col('status', 'Status', ['format' => 'status']), $col('reference', 'Reference')],
                        'post' => static fn (array $r) => array_merge($r, ['method' => self::METHODS[$r['method']] ?? (string) $r['method'], 'reference' => $r['reference'] ?: '—']),
                        'sql' => static function (SqlParams $b) use ($c, $p, $owner) {
                            $w = self::payoutConds($c, $b, true);
                            $w[] = $p->sql('COALESCE(pr.paid_at, pr.requested_at)', $b);
                            return 'SELECT ' . self::code('PAY-', 'pr.id', 6) . " AS id, COALESCE(pr.paid_at, pr.requested_at) AS date, u.full_name AS recipient,
                                           {$owner('pr')} AS recipientId, CASE WHEN pr.owner_type = 'affiliate' THEN 'Affiliate' ELSE 'Sales agent' END AS role,
                                           pr.method AS method, COALESCE(pr.account_masked, '') AS account, pr.amount AS amount, pr.status AS status,
                                           COALESCE(pr.transaction_reference, pr.processing_reference, '') AS reference
                                      FROM payout_requests pr JOIN users u ON u.id = pr.user_id LEFT JOIN sales_agent_profiles sp ON sp.user_id = pr.user_id
                                     WHERE " . implode(' AND ', $w);
                        },
                    ],
                ];
            default:
                return [
                    'rewards' => [
                        'id' => 'rewards', 'title' => 'Rewards redeemed', 'description' => 'Catalogue rewards claimed in the period', 'sort' => 'redemptions',
                        'columns' => [$col('reward', 'Reward', ['link' => 'reward', 'linkId' => 'rewardId']), $col('points', 'Cost', $pts), $col('redemptions', 'Redeemed', $num),
                            $col('pending', 'Pending', $num), $col('redeemed', 'Points spent', $pts)],
                        'sql' => static function (SqlParams $b) use ($c, $p) {
                            $w = [$p->sql('x.requested_at', $b)];
                            if ($c->status !== null) {
                                $w[] = 'x.status = ' . $b->add($c->status);
                            }
                            return 'SELECT ' . self::code('LR-', 'x.loyalty_reward_id', 3) . " AS rewardId, MAX(x.reward_name) AS reward, MAX(r.points_cost) AS points,
                                           COALESCE(SUM(x.status IN ('approved', 'completed')), 0) AS redemptions, COALESCE(SUM(x.status = 'pending'), 0) AS pending,
                                           COALESCE(SUM(CASE WHEN x.status IN ('approved', 'completed') THEN x.points END), 0) AS redeemed
                                      FROM loyalty_redemptions x LEFT JOIN loyalty_rewards r ON r.id = x.loyalty_reward_id
                                     WHERE " . implode(' AND ', $w) . ' GROUP BY x.loyalty_reward_id';
                        },
                    ],
                    'members' => [
                        'id' => 'members', 'title' => 'Most active members', 'description' => 'Points earned and redeemed in the period', 'sort' => 'earned',
                        'columns' => [$col('member', 'Member', ['link' => 'student', 'linkId' => 'memberId', 'sub' => 'tier']), $col('earned', 'Earned', $pts),
                            $col('redeemed', 'Redeemed', $pts), $col('balance', 'Balance now', $pts)],
                        'sql' => static fn (SqlParams $b) => 'SELECT s.student_code AS memberId, MAX(s.full_name) AS member, MAX(a.tier) AS tier,
                                           COALESCE(SUM(CASE WHEN ' . self::ISSUED . " THEN t.points END), 0) AS earned,
                                           -COALESCE(SUM(CASE WHEN t.type IN ('redeemed', 'returned') THEN t.points END), 0) AS redeemed,
                                           MAX(a.points_balance) AS balance
                                      FROM loyalty_transactions t JOIN loyalty_accounts a ON a.id = t.loyalty_account_id JOIN students s ON s.user_id = a.user_id
                                     WHERE s.deleted_at IS NULL AND " . $p->sql('t.created_at', $b) . ' GROUP BY a.id, s.student_code',
                    ],
                ];
        }
    }

    /** @return array<string, mixed> */
    public static function tableDef(ReportContext $c, string $type, string $tableId): array
    {
        $defs = self::tableDefs($c, $type);
        if (!isset($defs[$tableId])) {
            throw HttpException::notFound('That report table does not exist.');
        }
        return $defs[$tableId];
    }

    /** All table definitions of a report (exports). @return array<string, array<string, mixed>> */
    public static function allTables(ReportContext $c, string $type): array
    {
        return self::tableDefs($c, $type);
    }

    private static function firstPage(ReportContext $c, string $type, string $tableId): array
    {
        $def = self::tableDef($c, $type, $tableId);
        $page = self::page($def, 1, 10, '', '');
        return [
            'id' => $def['id'], 'title' => $def['title'], 'description' => $def['description'], 'columns' => $def['columns'],
            'sort' => $def['sort'], 'rows' => $page['items'],
            'page' => $page['page'], 'pageSize' => $page['pageSize'], 'total' => $page['total'], 'totalPages' => $page['totalPages'], 'dir' => $page['dir'],
        ];
    }

    /** Sorted + paginated rows of a table definition. */
    public static function page(array $def, int $page, int $size, string $sort, string $dir): array
    {
        $keys = array_column($def['columns'], 'key');
        $sort = in_array($sort, $keys, true) ? $sort : $def['sort'];
        $dir = $dir === 'asc' ? 'asc' : 'desc';
        $by = $def['sortAlias'][$sort] ?? $sort;
        $tie = $keys[0];
        $b = new SqlParams();
        $sql = ($def['sql'])($b);
        $total = (int) DB::value("SELECT COUNT(*) FROM ({$sql}) t", $b->all());
        $pages = max(1, (int) ceil($total / $size));
        $page = min($page, $pages);
        $rows = DB::all("SELECT * FROM ({$sql}) t ORDER BY t.`{$by}` {$dir}, t.`{$tie}` {$dir} LIMIT {$size} OFFSET " . (($page - 1) * $size), $b->all());
        return ['items' => array_map(static fn ($r) => self::present($def, $r), $rows), 'page' => $page, 'pageSize' => $size, 'total' => $total,
            'totalPages' => $pages, 'sort' => $sort, 'dir' => $dir];
    }

    /** Every row of a table (exports — never truncated). @return list<array<string, mixed>> */
    public static function allRows(array $def): array
    {
        $b = new SqlParams();
        $sql = ($def['sql'])($b);
        $tie = $def['columns'][0]['key'];
        $by = $def['sortAlias'][$def['sort']] ?? $def['sort'];
        return array_map(static fn ($r) => self::present($def, $r), DB::all("SELECT * FROM ({$sql}) t ORDER BY t.`{$by}` DESC, t.`{$tie}` DESC", $b->all()));
    }

    /** Typed row: numbers as numbers, dates as ISO, statuses as words. */
    private static function present(array $def, array $row): array
    {
        if (isset($def['post'])) {
            $row = ($def['post'])($row);
        }
        foreach ($def['columns'] as $col) {
            $k = $col['key'];
            $v = $row[$k] ?? null;
            $row[$k] = match ($col['format'] ?? 'text') {
                'currency' => $v === null ? 0.0 : round((float) $v, 2),
                'number', 'points' => $v === null ? 0 : (int) $v,
                'percent' => $v === null ? 0.0 : round((float) $v, 1),
                'date' => $v === null ? null : AuthService::iso((string) $v),
                'status' => $v === null ? null : str_replace('_', ' ', (string) $v),
                default => $v === null ? null : (string) $v,
            };
        }
        unset($row['items']);
        return $row;
    }

    // ================================================================== shared SQL

    /** Conditions on orders o / sales_orders so for the context's filters. @return list<string> */
    public static function orderConds(ReportContext $c, SqlParams $b, bool $orderStatus, bool $course): array
    {
        $w = [];
        if ($c->affiliateId !== null) {
            $w[] = 'o.affiliate_id = ' . $b->add($c->affiliateId);
        }
        if ($c->agentId !== null) {
            $w[] = 'so.sales_agent_id = ' . $b->add($c->agentId);
        }
        if ($course && $c->courseId !== null) {
            $w[] = 'EXISTS (SELECT 1 FROM order_items fi WHERE fi.order_id = o.id AND fi.course_id = ' . $b->add($c->courseId) . ')';
        }
        if ($orderStatus && $c->status !== null) {
            $w[] = 'o.status = ' . $b->add($c->status);
        }
        if ($c->channel !== null) {
            $w[] = self::CHANNEL_SQL . ' = ' . $b->add($c->channel);
        }
        return $w ?: ['1 = 1'];
    }

    /**
     * Cash in / out on the payment date, grouped by $group (SQL expression; null = one row).
     * opts: orderStatus (apply the status filter to orders), affiliate (affiliate orders only; the
     * status filter is the affiliate's status), agentOnly (sales-agent orders only), byCourse (split
     * by course line share).
     * @return array<string, array{paid: string, refunded: string, net: string, orders: int, refund_orders: int, customers: int, affiliates: int}>
     */
    public static function cash(ReportContext $c, Period $p, ?string $group, array $opts = []): array
    {
        $b = new SqlParams();
        $share = !empty($opts['byCourse']) || $c->courseId !== null;
        $join = $share ? 'JOIN ' . self::ISHARE . ' ish ON ish.order_id = o.id' . ($c->courseId !== null ? ' AND ish.course_id = ' . $b->add($c->courseId) : '') : '';
        $f = $share ? 'ish.share' : '1';
        $w = self::orderConds($c, $b, !empty($opts['orderStatus']), !$share);
        if (!empty($opts['affiliate'])) {
            $w[] = 'o.affiliate_id IS NOT NULL';
            if ($c->status !== null) {
                $w[] = 'EXISTS (SELECT 1 FROM affiliates fa WHERE fa.id = o.affiliate_id AND fa.status = ' . $b->add($c->status) . ')';
            }
        }
        if (!empty($opts['agentOnly'])) {
            $w[] = 'so.id IS NOT NULL';
        }
        $w[] = self::CASH;
        $w[] = $p->sql('p.paid_at', $b);
        $k = $group ?? "'all'";
        $rows = DB::all(
            "SELECT {$k} AS k,
                    ROUND(COALESCE(SUM(CASE WHEN p.type = 'payment' THEN p.amount * {$f} END), 0), 2) AS paid,
                    ROUND(COALESCE(SUM(CASE WHEN p.type = 'refund' THEN p.amount * {$f} END), 0), 2) AS refunded,
                    COUNT(DISTINCT CASE WHEN p.type = 'payment' THEN p.order_id END) AS orders,
                    COUNT(DISTINCT CASE WHEN p.type = 'refund' THEN p.order_id END) AS refund_orders,
                    COUNT(DISTINCT CASE WHEN p.type = 'payment' THEN o.student_id END) AS customers,
                    COUNT(DISTINCT CASE WHEN p.type = 'payment' THEN o.affiliate_id END) AS affiliates
               FROM payments p JOIN orders o ON o.id = p.order_id LEFT JOIN sales_orders so ON so.order_id = o.id {$join}
              WHERE " . implode(' AND ', $w) . ' GROUP BY k',
            $b->all(),
        );
        $out = [];
        foreach ($rows as $r) {
            $paid = Compare::dec($r['paid']);
            $refunded = Compare::dec($r['refunded']);
            $out[(string) $r['k']] = ['paid' => $paid, 'refunded' => $refunded, 'net' => bcsub($paid, $refunded, 2), 'orders' => (int) $r['orders'],
                'refund_orders' => (int) $r['refund_orders'], 'customers' => (int) $r['customers'], 'affiliates' => (int) $r['affiliates']];
        }
        return $out;
    }

    /** One cash row for the whole period (zeros when there is none). */
    public static function cashTotals(ReportContext $c, Period $p, array $opts = []): array
    {
        return self::cash($c, $p, null, $opts)['all']
            ?? ['paid' => '0.00', 'refunded' => '0.00', 'net' => '0.00', 'orders' => 0, 'refund_orders' => 0, 'customers' => 0, 'affiliates' => 0];
    }

    /** Booked order value (orders placed, cancelled excluded) and orders placed. @return array{value: string, count: int} */
    public static function booked(ReportContext $c, Period $p): array
    {
        $b = new SqlParams();
        $share = $c->courseId !== null;
        $join = $share ? 'JOIN ' . self::ISHARE . ' ish ON ish.order_id = o.id AND ish.course_id = ' . $b->add($c->courseId) : '';
        $w = self::orderConds($c, $b, true, !$share);
        $w[] = $p->sql('o.placed_at', $b);
        $r = DB::first(
            "SELECT ROUND(COALESCE(SUM(CASE WHEN o.status <> 'cancelled' THEN o.total * " . ($share ? 'ish.share' : '1') . " END), 0), 2) AS v, COUNT(DISTINCT o.id) AS n
               FROM orders o LEFT JOIN sales_orders so ON so.order_id = o.id {$join} WHERE " . implode(' AND ', $w),
            $b->all(),
        ) ?? [];
        return ['value' => Compare::dec($r['v'] ?? '0'), 'count' => (int) ($r['n'] ?? 0)];
    }

    /** Conditions on commissions c (ownership first, then filters). @return list<string> */
    public static function commissionConds(ReportContext $c, SqlParams $b, bool $status): array
    {
        $w = [];
        if ($c->affiliateId !== null && $c->agentId !== null) {
            $w[] = "((c.source_type = 'affiliate' AND c.affiliate_id = " . $b->add($c->affiliateId) . ") OR (c.source_type = 'sales_agent' AND c.beneficiary_user_id = " . $b->add($c->agentId) . '))';
        } elseif ($c->affiliateId !== null) {
            $w[] = "c.source_type = 'affiliate' AND c.affiliate_id = " . $b->add($c->affiliateId);
        } elseif ($c->agentId !== null) {
            $w[] = "c.source_type = 'sales_agent' AND c.beneficiary_user_id = " . $b->add($c->agentId);
        }
        if ($c->courseId !== null) {
            $w[] = 'c.course_id = ' . $b->add($c->courseId);
        }
        if ($status && $c->status !== null) {
            $w[] = 'c.status = ' . $b->add($c->status);
        }
        if ($c->channel !== null) {
            $w[] = $c->channel === 'direct' ? '1 = 0' : 'c.source_type = ' . $b->add($c->channel);
        }
        return $w ?: ['1 = 1'];
    }

    /** Conditions on payout_requests pr. @return list<string> */
    public static function payoutConds(ReportContext $c, SqlParams $b, bool $status): array
    {
        $w = [];
        if ($c->affiliateId !== null && $c->agentId !== null) {
            $w[] = "((pr.owner_type = 'affiliate' AND pr.affiliate_id = " . $b->add($c->affiliateId) . ") OR (pr.owner_type = 'sales_agent' AND pr.user_id = " . $b->add($c->agentId) . '))';
        } elseif ($c->affiliateId !== null) {
            $w[] = "pr.owner_type = 'affiliate' AND pr.affiliate_id = " . $b->add($c->affiliateId);
        } elseif ($c->agentId !== null) {
            $w[] = "pr.owner_type = 'sales_agent' AND pr.user_id = " . $b->add($c->agentId);
        }
        if ($status && $c->status !== null) {
            $w[] = 'pr.status = ' . $b->add($c->status);
        }
        return $w ?: ['1 = 1'];
    }

    /** SQL for a padded public code like AFF-0007 (never truncates ids longer than the pad). */
    public static function code(string $prefix, string $column, int $pad): string
    {
        return "CONCAT('{$prefix}', IF({$column} < " . (10 ** $pad) . ", LPAD({$column}, {$pad}, '0'), {$column}))";
    }

    /** k → v map from a two-column query. @return array<string, mixed> */
    public static function pairs(string $sql, SqlParams $b): array
    {
        $out = [];
        foreach (DB::all($sql, $b->all()) as $r) {
            $out[(string) $r['k']] = $r['v'];
        }
        return $out;
    }

    /** @return array<string, string> course id → title */
    public static function courseNames(): array
    {
        return self::pairs('SELECT id AS k, title AS v FROM courses', new SqlParams());
    }

    /** cash rows → label => value using a field and a label map. */
    private static function labelled(array $rows, string $field, array $labels): array
    {
        $out = [];
        foreach ($rows as $k => $r) {
            $label = $labels[$k] ?? (string) $k;
            $out[$label] = bcadd($out[$label] ?? '0', (string) $r[$field], 2);
        }
        return $out;
    }

    private static function relabel(array $pairs, array $labels): array
    {
        $out = [];
        foreach ($pairs as $k => $v) {
            $label = $labels[$k] ?? ucwords(str_replace('_', ' ', (string) $k));
            $out[$label] = bcadd($out[$label] ?? '0', Compare::dec($v), 2);
        }
        return $out;
    }

    /** Largest non-zero items first (top 8). */
    private static function top(array $map, bool $int = false): array
    {
        $items = [];
        foreach ($map as $label => $v) {
            if (bccomp((string) $v, '0', 2) !== 0) {
                $items[] = ['label' => (string) $label, 'value' => $int ? (int) $v : round((float) $v, 2)];
            }
        }
        usort($items, static fn ($a, $b) => $b['value'] <=> $a['value']);
        return array_slice($items, 0, 8);
    }
}
