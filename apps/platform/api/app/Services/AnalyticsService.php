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

/**
 * Analytics: every section compares the chosen period with an earlier one (previous period of
 * the same length, or the same period last year). All figures are SQL aggregates over the module
 * tables using ReportService's money definitions; series are zero-filled per bucket.
 */
final class AnalyticsService
{
    private const COMPARE = ['previous', 'last_year', 'none'];
    private const SOURCE_LABEL = ['direct' => 'Direct', 'referral' => 'Referral', 'affiliate' => 'Affiliate', 'sales' => 'Sales agent', 'admin' => 'Added by staff', 'import' => 'Import'];
    private const ORDER_STATUS = ['pending' => 'Pending', 'confirmed' => 'Confirmed', 'completed' => 'Completed', 'cancelled' => 'Cancelled', 'refunded' => 'Refunded'];
    public const METRICS = ['revenue', 'refunds', 'orders', 'students', 'enrollments', 'commissions'];

    /** GET /api/analytics/options */
    public static function options(Request $request): array
    {
        ReportContext::for($request, 'analytics');
        $o = ReportService::options($request);
        return ['courses' => $o['courses'], 'affiliates' => $o['affiliates'], 'agents' => $o['agents']];
    }

    /** GET /api/analytics — the whole analytics result for the filters. */
    public static function analytics(Request $request): array
    {
        $c = ReportContext::for($request, 'analytics', '90d', 'period');
        $mode = (string) ($request->query('compare') ?? 'previous');
        if (!in_array($mode, self::COMPARE, true)) {
            throw HttpException::validation(['compare' => 'Choose a valid comparison.']);
        }
        $a = new self($c, $c->period, $c->period->previous($mode));
        $revenue = $a->revenue();
        $students = $a->students();
        $courses = $a->courses();
        $orders = $a->orders();
        $commissions = $a->commissions();
        return [
            'period' => [
                'label' => $a->cur->label(), 'previousLabel' => $a->prev?->label(), 'granularity' => $a->g, 'days' => $a->cur->days(),
                'from' => $a->cur->from, 'to' => $a->cur->to, 'compare' => $mode,
            ],
            'headline' => [$revenue['metrics'][0], $orders['metrics'][1], $students['metrics'][0], $courses['metrics'][0], $commissions['metrics'][0]],
            'revenue' => $revenue,
            'students' => $students,
            'courses' => $courses,
            'orders' => $orders,
            'affiliates' => $a->affiliates(),
            'agents' => $a->agents(),
            'commissions' => $commissions,
        ];
    }

    /** GET /api/analytics/timeseries?metric=&granularity= — one zero-filled series. */
    public static function timeseries(Request $request): array
    {
        $c = ReportContext::for($request, 'analytics', '30d', 'period');
        $metric = (string) ($request->query('metric') ?? 'revenue');
        if (!in_array($metric, self::METRICS, true)) {
            throw HttpException::validation(['metric' => 'Choose one of: ' . implode(', ', self::METRICS) . '.']);
        }
        $g = $request->query('granularity');
        if ($g !== null && !in_array($g, ['day', 'week', 'month'], true)) {
            throw HttpException::validation(['granularity' => 'Choose day, week or month.']);
        }
        $a = new self($c, $c->period, null, $g);
        $money = in_array($metric, ['revenue', 'refunds', 'commissions'], true);
        $byDay = match ($metric) {
            'revenue' => $a->cashByDay($c->period, 'net'),
            'refunds' => $a->cashByDay($c->period, 'refunded'),
            'orders' => $a->countByDay($c->period, 'orders o LEFT JOIN sales_orders so ON so.order_id = o.id', 'o.placed_at', static fn (SqlParams $b) => ReportService::orderConds($c, $b, false, true)),
            'students' => $a->countByDay($c->period, 'students s', 's.created_at', fn (SqlParams $b) => $a->studentConds($b)),
            'enrollments' => $a->countByDay($c->period, 'enrollments e JOIN students s ON s.id = e.student_id', 'e.enrolled_at', fn (SqlParams $b) => $a->enrollmentConds($b)),
            'commissions' => $a->commissionByDay($c->period, null),
        };
        $values = Period::fill($byDay, $a->buckets, $money ? 2 : 0);
        return [
            'metric' => $metric, 'format' => $money ? 'currency' : 'number', 'granularity' => $a->g, 'period' => $c->period->toArray(),
            'points' => array_map(static fn ($bk, $v) => ['label' => $bk['label'], 'from' => $bk['from'], 'to' => $bk['to'], 'value' => $money ? round((float) $v, 2) : (int) $v], $a->buckets, $values),
            'total' => $money ? round((float) array_reduce($values, static fn ($s, $v) => bcadd($s, $v, 2), '0'), 2) : array_sum(array_map('intval', $values)),
        ];
    }

    // ================================================================== instance (one request)

    public readonly string $g;
    /** @var list<array{label: string, from: string, to: string}> */
    public readonly array $buckets;
    /** @var list<array{label: string, from: string, to: string}>|null */
    private readonly ?array $prevBuckets;

    private function __construct(private readonly ReportContext $c, public readonly Period $cur, public readonly ?Period $prev, ?string $granularity = null)
    {
        $this->g = $granularity ?? $cur->granularity();
        $this->buckets = $cur->buckets($this->g);
        $this->prevBuckets = $prev?->buckets($this->g);
    }

    private function metric(string $label, callable $value, string $format, string $hint, bool $invert = false): array
    {
        return Compare::metric($label, $value($this->cur), $this->prev ? $value($this->prev) : null, $format, $hint, $invert);
    }

    /** Current vs previous per bucket (the previous bucket at the same position). */
    private function points(callable $byDay, int $scale = 2): array
    {
        $cur = Period::fill($byDay($this->cur), $this->buckets, $scale);
        $prev = $this->prev ? Period::fill($byDay($this->prev), (array) $this->prevBuckets, $scale) : null;
        $num = static fn ($v) => $scale > 0 ? round((float) $v, 2) : (int) $v;
        $out = [];
        foreach ($this->buckets as $i => $bk) {
            $out[] = ['label' => $bk['label'], 'current' => $num($cur[$i]), 'previous' => $prev === null ? null : $num($prev[$i] ?? 0)];
        }
        return $out;
    }

    /** label → value for both periods, largest first. */
    private function items(callable $byLabel, int $top, bool $int = false, array $ids = []): array
    {
        $cur = $byLabel($this->cur);
        $prev = $this->prev ? $byLabel($this->prev) : [];
        $num = static fn ($v) => $int ? (int) $v : round((float) $v, 2);
        $out = [];
        foreach (array_unique([...array_keys($cur), ...array_keys($prev)]) as $label) {
            $item = ['label' => (string) $label, 'current' => $num($cur[$label] ?? 0), 'previous' => $this->prev ? $num($prev[$label] ?? 0) : null];
            if (isset($ids[$label])) {
                $item['id'] = $ids[$label];
            }
            if ($item['current'] != 0 || ($item['previous'] ?? 0) != 0) {
                $out[] = $item;
            }
        }
        usort($out, static fn ($a, $b) => [$b['current'], $b['previous'] ?? 0] <=> [$a['current'], $a['previous'] ?? 0]);
        return array_slice($out, 0, $top);
    }

    // ------------------------------------------------------------------ data access

    /** day → value of a cash field (net / paid / refunded / orders). */
    public function cashByDay(Period $p, string $field, array $opts = []): array
    {
        return array_map(static fn ($r) => $r[$field], ReportService::cash($this->c, $p, Period::daySql('p.paid_at'), $opts));
    }

    /** day → COUNT(*) for "FROM {$from} WHERE {conds} AND {$col} in period". */
    public function countByDay(Period $p, string $from, string $col, callable $conds, string $count = 'COUNT(*)'): array
    {
        $b = new SqlParams();
        $w = $conds($b);
        $w[] = $p->sql($col, $b);
        return ReportService::pairs('SELECT ' . Period::daySql($col) . " AS k, {$count} AS v FROM {$from} WHERE " . implode(' AND ', $w) . ' GROUP BY k', $b);
    }

    private function count(Period $p, string $from, string $col, callable $conds, string $count = 'COUNT(*)'): int
    {
        $b = new SqlParams();
        $w = $conds($b);
        $w[] = $p->sql($col, $b);
        return (int) DB::value("SELECT {$count} FROM {$from} WHERE " . implode(' AND ', $w), $b->all());
    }

    /** day → live commission (source: affiliate | sales_agent | null for both). */
    public function commissionByDay(Period $p, ?string $source): array
    {
        $b = new SqlParams();
        $w = ReportService::commissionConds($this->c, $b, false);
        if ($source !== null) {
            $w[] = 'c.source_type = ' . $b->add($source);
        }
        $w[] = $p->sql('c.earned_at', $b);
        return ReportService::pairs('SELECT ' . Period::daySql('c.earned_at') . ' AS k, SUM(' . ReportService::LIVE . ') AS v FROM commissions c WHERE ' . implode(' AND ', $w) . ' GROUP BY k', $b);
    }

    /** Students matching the filters (course = enrolled in it; affiliate = referred by it; agent = their lead / customer). */
    public function studentConds(SqlParams $b): array
    {
        $c = $this->c;
        $w = ['s.deleted_at IS NULL'];
        if ($c->courseId !== null) {
            $w[] = 'EXISTS (SELECT 1 FROM enrollments fe WHERE fe.student_id = s.id AND fe.course_id = ' . $b->add($c->courseId) . ')';
        }
        if ($c->affiliateId !== null) {
            $w[] = 'EXISTS (SELECT 1 FROM referrals fr WHERE fr.student_id = s.id AND fr.affiliate_id = ' . $b->add($c->affiliateId) . ')';
        }
        if ($c->agentId !== null) {
            $w[] = '(EXISTS (SELECT 1 FROM sales_leads fl WHERE fl.student_id = s.id AND fl.deleted_at IS NULL AND fl.sales_agent_id = ' . $b->add($c->agentId) . ')'
                . ' OR EXISTS (SELECT 1 FROM customers fc WHERE fc.student_id = s.id AND fc.sales_agent_id = ' . $b->add($c->agentId) . '))';
        }
        if ($c->channel !== null) {
            $w[] = 's.source IN ' . match ($c->channel) {
                'affiliate' => "('affiliate', 'referral')",
                'sales_agent' => "('sales')",
                default => "('direct', 'admin', 'import')",
            };
        }
        return $w;
    }

    /** Enrollments e (joined to students s) matching the filters; the channel is the enrollment's source. */
    public function enrollmentConds(SqlParams $b): array
    {
        $c = $this->c;
        $w = ['s.deleted_at IS NULL'];
        if ($c->courseId !== null) {
            $w[] = 'e.course_id = ' . $b->add($c->courseId);
        }
        if ($c->affiliateId !== null) {
            $w[] = 'EXISTS (SELECT 1 FROM referrals fr WHERE fr.student_id = e.student_id AND fr.affiliate_id = ' . $b->add($c->affiliateId) . ')';
        }
        if ($c->agentId !== null) {
            $w[] = '(EXISTS (SELECT 1 FROM sales_leads fl WHERE fl.student_id = e.student_id AND fl.deleted_at IS NULL AND fl.sales_agent_id = ' . $b->add($c->agentId) . ')'
                . ' OR EXISTS (SELECT 1 FROM customers fc WHERE fc.student_id = e.student_id AND fc.sales_agent_id = ' . $b->add($c->agentId) . '))';
        }
        if ($c->channel !== null) {
            $w[] = 'e.source IN ' . match ($c->channel) {
                'affiliate' => "('affiliate', 'referral')",
                'sales_agent' => "('sales')",
                default => "('direct', 'admin', 'import', 'order')",
            };
        }
        return $w;
    }

    // ------------------------------------------------------------------ sections

    private function revenue(): array
    {
        $cash = fn (Period $p) => ReportService::cashTotals($this->c, $p);
        $names = ReportService::courseNames();
        return [
            'metrics' => [
                $this->metric('Net revenue', fn ($p) => $cash($p)['net'], 'currency', 'Payments received minus refunds'),
                $this->metric('Average order value', fn ($p) => ($x = $cash($p))['orders'] > 0 ? bcdiv($x['paid'], (string) $x['orders'], 2) : '0', 'currency', 'Paid per order with a payment'),
                $this->metric('Revenue per customer', fn ($p) => ($x = $cash($p))['customers'] > 0 ? bcdiv($x['net'], (string) $x['customers'], 2) : '0', 'currency', 'Net revenue ÷ paying students'),
                $this->metric('Refund rate', fn ($p) => Compare::pct(($x = $cash($p))['refunded'], $x['paid']), 'percent', 'Refunds as a share of payments received', true),
            ],
            'trend' => $this->points(fn ($p) => $this->cashByDay($p, 'net')),
            'byChannel' => $this->items(fn ($p) => self::sumBy(ReportService::cash($this->c, $p, ReportService::CHANNEL_SQL), 'net', ReportService::CHANNEL_LABEL), 3),
            'byCourse' => $this->items(fn ($p) => self::sumBy(ReportService::cash($this->c, $p, 'ish.course_id', ['byCourse' => true]), 'net', $names), 6),
        ];
    }

    private function students(): array
    {
        $from = 'students s';
        $joined = fn (Period $p) => $this->count($p, $from, 's.created_at', fn ($b) => $this->studentConds($b));
        $paying = fn (Period $p) => $this->count($p, $from, 's.created_at', fn ($b) => [...$this->studentConds($b),
            "EXISTS (SELECT 1 FROM orders po WHERE po.student_id = s.id AND po.payment_status IN ('paid', 'partially_refunded', 'refunded'))"]);
        $referred = fn (Period $p) => $this->count($p, $from, 's.created_at', fn ($b) => [...$this->studentConds($b), "s.source IN ('referral', 'affiliate')"]);
        $active = function (Period $p): int {
            $b = new SqlParams();
            $w = $this->enrollmentConds($b);
            if (!$p->isAll()) {
                $w[] = 'e.enrolled_at < ' . $b->add((string) $p->endUtc());
                $w[] = "(e.status = 'active' OR (e.completed_at IS NOT NULL AND e.completed_at >= " . $b->add((string) $p->startUtc()) . '))';
            } else {
                $w[] = "e.status IN ('active', 'completed')";
            }
            return (int) DB::value('SELECT COUNT(DISTINCT e.student_id) FROM enrollments e JOIN students s ON s.id = e.student_id WHERE ' . implode(' AND ', $w), $b->all());
        };
        $b = new SqlParams();
        $total = (int) DB::value('SELECT COUNT(*) FROM students s WHERE ' . implode(' AND ', $this->studentConds($b)), $b->all());
        $growth = $this->points(fn ($p) => $this->countByDay($p, $from, 's.created_at', fn ($b) => $this->studentConds($b)), 0);
        $b = new SqlParams();
        $w = $this->studentConds($b);
        if (!$this->cur->isAll()) {
            $w[] = 's.created_at < ' . $b->add((string) $this->cur->startUtc());
        } else {
            $w[] = 's.created_at < ' . $b->add(Dates::dayBoundUtc($this->buckets[0]['from']));
        }
        $running = (int) DB::value('SELECT COUNT(*) FROM students s WHERE ' . implode(' AND ', $w), $b->all());
        foreach ($growth as &$pt) {
            $running += $pt['current'];
            $pt['total'] = $running;
        }
        unset($pt);
        return [
            'metrics' => [
                $this->metric('New students', $joined, 'number', "{$total} students in total"),
                $this->metric('Active learners', $active, 'number', 'Enrolled and studying during the period'),
                $this->metric('Paying rate', fn ($p) => Compare::pct($paying($p), $joined($p)), 'percent', 'New students who have paid for a course'),
                $this->metric('Referred share', fn ($p) => Compare::pct($referred($p), $joined($p)), 'percent', 'Joined through a referral or affiliate'),
            ],
            'growth' => $growth,
            'bySource' => $this->items(function (Period $p) use ($from) {
                $b = new SqlParams();
                $w = $this->studentConds($b);
                $w[] = $p->sql('s.created_at', $b);
                $rows = ReportService::pairs("SELECT s.source AS k, COUNT(*) AS v FROM {$from} WHERE " . implode(' AND ', $w) . ' GROUP BY s.source', $b);
                $out = [];
                foreach ($rows as $k => $v) {
                    $out[self::SOURCE_LABEL[$k] ?? ucfirst((string) $k)] = (int) $v;
                }
                return $out;
            }, 6, true),
        ];
    }

    private function courses(): array
    {
        $from = 'enrollments e JOIN students s ON s.id = e.student_id';
        $conds = fn ($b) => $this->enrollmentConds($b);
        $completionRate = function (Period $p) use ($from, $conds): float {
            $b = new SqlParams();
            $w = $conds($b);
            $w[] = "e.status IN ('completed', 'cancelled')";
            if (!$p->isAll()) {
                $w[] = 'e.enrolled_at < ' . $b->add((string) $p->endUtc());
            }
            $r = DB::first("SELECT COALESCE(SUM(e.status = 'completed'), 0) AS done, COUNT(*) AS n FROM {$from} WHERE " . implode(' AND ', $w), $b->all()) ?? [];
            return Compare::pct((int) $r['done'], (int) $r['n']);
        };
        $selling = fn (Period $p) => count(array_filter(ReportService::cash($this->c, $p, 'ish.course_id', ['byCourse' => true]), static fn ($r) => bccomp($r['paid'], '0', 2) > 0));

        // Course table: revenue (both periods), enrollments, paid orders and all-time completion.
        $names = ReportService::courseNames();
        $cashCur = ReportService::cash($this->c, $this->cur, 'ish.course_id', ['byCourse' => true]);
        $cashPrev = $this->prev ? ReportService::cash($this->c, $this->prev, 'ish.course_id', ['byCourse' => true]) : [];
        $b = new SqlParams();
        $w = $conds($b);
        $w[] = $this->cur->sql('e.enrolled_at', $b);
        $enrolled = ReportService::pairs("SELECT e.course_id AS k, COUNT(*) AS v FROM {$from} WHERE " . implode(' AND ', $w) . ' GROUP BY e.course_id', $b);
        $b = new SqlParams();
        $w = $conds($b);
        $w[] = "e.status IN ('completed', 'cancelled')";
        $finished = [];
        foreach (DB::all("SELECT e.course_id AS k, SUM(e.status = 'completed') AS done, COUNT(*) AS n FROM {$from} WHERE " . implode(' AND ', $w) . ' GROUP BY e.course_id', $b->all()) as $r) {
            $finished[(string) $r['k']] = Compare::pct((int) $r['done'], (int) $r['n']);
        }
        $rows = [];
        foreach (array_unique([...array_keys($cashCur), ...array_map('strval', array_keys($enrolled))]) as $id) {
            $rows[] = [
                'id' => (string) $id, 'course' => $names[$id] ?? "Course {$id}",
                'revenue' => round((float) ($cashCur[$id]['net'] ?? 0), 2),
                'previousRevenue' => $this->prev ? round((float) ($cashPrev[$id]['net'] ?? 0), 2) : null,
                'enrollments' => (int) ($enrolled[$id] ?? 0),
                'completionRate' => $finished[$id] ?? 0.0,
                'orders' => (int) ($cashCur[$id]['orders'] ?? 0),
            ];
        }
        usort($rows, static fn ($a, $b) => [$b['revenue'], $b['enrollments']] <=> [$a['revenue'], $a['enrollments']]);
        return [
            'metrics' => [
                $this->metric('Enrollments', fn ($p) => $this->count($p, $from, 'e.enrolled_at', $conds), 'number', 'New enrollments in the period'),
                $this->metric('Completions', fn ($p) => $this->count($p, $from, 'e.completed_at', fn ($b) => [...$conds($b), "e.status = 'completed'"]), 'number', 'Courses finished'),
                $this->metric('Completion rate', $completionRate, 'percent', 'Of finished enrollments, all time to period end'),
                $this->metric('Courses selling', $selling, 'number', 'With at least one payment'),
            ],
            'enrollments' => $this->points(fn ($p) => $this->countByDay($p, $from, 'e.enrolled_at', $conds), 0),
            'performance' => array_slice($rows, 0, 8),
        ];
    }

    private function orders(): array
    {
        $from = 'orders o LEFT JOIN sales_orders so ON so.order_id = o.id';
        $conds = fn ($b) => ReportService::orderConds($this->c, $b, false, true);
        $placed = fn (Period $p) => $this->count($p, $from, 'o.placed_at', $conds);
        $paidPlaced = fn (Period $p) => $this->count($p, $from, 'o.placed_at', fn ($b) => [...$conds($b), "o.payment_status IN ('paid', 'partially_refunded', 'refunded')"]);
        $lost = fn (Period $p) => $this->count($p, $from, 'o.placed_at', fn ($b) => [...$conds($b),
            "(o.status = 'cancelled' OR (o.payment_status = 'unpaid' AND EXISTS (SELECT 1 FROM payments fp WHERE fp.order_id = o.id AND fp.type = 'payment' AND fp.status = 'failed')))"]);
        return [
            'metrics' => [
                $this->metric('Orders placed', $placed, 'number', 'All orders created'),
                $this->metric('Paid orders', fn ($p) => ReportService::cashTotals($this->c, $p)['orders'], 'number', 'Orders with a payment received'),
                $this->metric('Payment conversion', fn ($p) => Compare::pct($paidPlaced($p), $placed($p)), 'percent', 'Placed orders that are paid'),
                $this->metric('Failed or cancelled', fn ($p) => Compare::pct($lost($p), $placed($p)), 'percent', 'Share of placed orders', true),
            ],
            'trend' => $this->points(fn ($p) => $this->countByDay($p, $from, 'o.placed_at', $conds), 0),
            'statusMix' => $this->items(function (Period $p) use ($from, $conds) {
                $b = new SqlParams();
                $w = $conds($b);
                $w[] = $p->sql('o.placed_at', $b);
                $out = [];
                foreach (ReportService::pairs("SELECT o.status AS k, COUNT(*) AS v FROM {$from} WHERE " . implode(' AND ', $w) . ' GROUP BY o.status', $b) as $k => $v) {
                    $out[self::ORDER_STATUS[$k] ?? (string) $k] = (int) $v;
                }
                return $out;
            }, 6, true),
            'byMethod' => $this->items(fn ($p) => self::sumBy(ReportService::cash($this->c, $p, 'p.method'), 'orders', ReportService::METHODS), 5, true),
        ];
    }

    private function affiliates(): array
    {
        $c = $this->c;
        $allowed = $c->channel === null || $c->channel === 'affiliate';
        $clickConds = function (SqlParams $b) use ($c, $allowed): array {
            $w = [$allowed ? '1 = 1' : '1 = 0'];
            if ($c->affiliateId !== null) {
                $w[] = 'al.affiliate_id = ' . $b->add($c->affiliateId);
            }
            if ($c->courseId !== null) {
                $w[] = 'al.course_id = ' . $b->add($c->courseId);
            }
            return $w;
        };
        $refConds = function (SqlParams $b) use ($c, $allowed): array {
            $w = [$allowed ? '1 = 1' : '1 = 0'];
            if ($c->affiliateId !== null) {
                $w[] = 'r.affiliate_id = ' . $b->add($c->affiliateId);
            }
            return $w;
        };
        $clicksFrom = 'referral_clicks rc JOIN affiliate_links al ON al.id = rc.affiliate_link_id';
        $clicks = fn (Period $p) => $this->count($p, $clicksFrom, 'rc.created_at', $clickConds);
        $cash = fn (Period $p) => ReportService::cashTotals($c, $p, ['affiliate' => true]);
        $signups = fn (Period $p) => $this->count($p, 'referrals r', 'r.registered_at', $refConds);
        $qualified = fn (Period $p) => $this->count($p, 'referrals r', 'r.qualified_at', $refConds);

        $curClicks = Period::fill($this->countByDay($this->cur, $clicksFrom, 'rc.created_at', $clickConds), $this->buckets, 0);
        $curOrders = Period::fill($this->cashByDay($this->cur, 'orders', ['affiliate' => true]), $this->buckets, 0);
        $prevClicks = $this->prev ? Period::fill($this->countByDay($this->prev, $clicksFrom, 'rc.created_at', $clickConds), (array) $this->prevBuckets, 0) : null;
        $prevOrders = $this->prev ? Period::fill($this->cashByDay($this->prev, 'orders', ['affiliate' => true]), (array) $this->prevBuckets, 0) : null;
        $conversion = [];
        foreach ($this->buckets as $i => $bk) {
            $conversion[] = [
                'label' => $bk['label'], 'clicks' => (int) $curClicks[$i], 'orders' => (int) $curOrders[$i],
                'current' => Compare::pct((int) $curOrders[$i], (int) $curClicks[$i]),
                'previous' => $prevClicks === null ? null : Compare::pct((int) ($prevOrders[$i] ?? 0), (int) ($prevClicks[$i] ?? 0)),
            ];
        }

        // Top affiliates: clicks, paid orders and revenue in the period.
        $b = new SqlParams();
        $w = $clickConds($b);
        $w[] = $this->cur->sql('rc.created_at', $b);
        $clicksBy = ReportService::pairs("SELECT al.affiliate_id AS k, COUNT(*) AS v FROM {$clicksFrom} WHERE " . implode(' AND ', $w) . ' GROUP BY al.affiliate_id', $b);
        $cashBy = ReportService::cash($c, $this->cur, 'o.affiliate_id', ['affiliate' => true]);
        $prevBy = $this->prev ? ReportService::cash($c, $this->prev, 'o.affiliate_id', ['affiliate' => true]) : [];
        $ids = array_values(array_unique([...array_map('strval', array_keys($clicksBy)), ...array_map('strval', array_keys($cashBy))]));
        $names = $ids ? ReportService::pairs('SELECT a.id AS k, u.full_name AS v FROM affiliates a JOIN users u ON u.id = a.user_id WHERE a.id IN ' . ($nb = new SqlParams())->in(array_map('intval', $ids)), $nb) : [];
        $top = [];
        foreach ($ids as $id) {
            $orders = (int) ($cashBy[$id]['orders'] ?? 0);
            $n = (int) ($clicksBy[$id] ?? 0);
            $top[] = [
                'id' => AffiliateService::number((int) $id), 'name' => (string) ($names[$id] ?? AffiliateService::number((int) $id)), 'clicks' => $n, 'orders' => $orders,
                'conversion' => Compare::pct($orders, $n), 'revenue' => round((float) ($cashBy[$id]['net'] ?? 0), 2),
                'previousRevenue' => $this->prev ? round((float) ($prevBy[$id]['net'] ?? 0), 2) : null,
            ];
        }
        usort($top, static fn ($a, $b) => [$b['revenue'], $b['clicks']] <=> [$a['revenue'], $a['clicks']]);

        $pv = fn (callable $f) => $this->prev ? $f($this->prev) : null;
        return [
            'metrics' => [
                $this->metric('Link clicks', $clicks, 'number', 'Referral link visits'),
                $this->metric('Referred orders', fn ($p) => $cash($p)['orders'], 'number', 'Affiliate orders with a payment'),
                $this->metric('Click-to-order rate', fn ($p) => Compare::pct($cash($p)['orders'], $clicks($p)), 'percent', 'Paid orders ÷ clicks'),
                $this->metric('Referred revenue', fn ($p) => $cash($p)['net'], 'currency', 'Net revenue'),
            ],
            'funnel' => [
                ['stage' => 'Clicks', 'current' => $clicks($this->cur), 'previous' => $pv($clicks)],
                ['stage' => 'Sign-ups', 'current' => $signups($this->cur), 'previous' => $pv($signups)],
                ['stage' => 'Qualified', 'current' => $qualified($this->cur), 'previous' => $pv($qualified)],
                ['stage' => 'Paid orders', 'current' => $cash($this->cur)['orders'], 'previous' => $this->prev ? $cash($this->prev)['orders'] : null],
            ],
            'conversion' => $conversion,
            'top' => array_slice(array_values(array_filter($top, static fn ($r) => $r['clicks'] || $r['orders'] || $r['previousRevenue'])), 0, 8),
        ];
    }

    private function agents(): array
    {
        $c = $this->c;
        $allowed = $c->channel === null || $c->channel === 'sales_agent';
        $cash = fn (Period $p) => ReportService::cashTotals($c, $p, ['agentOnly' => true]);
        $leadConds = function (SqlParams $b) use ($c, $allowed): array {
            $w = [$allowed ? 'l.deleted_at IS NULL' : '1 = 0'];
            if ($c->agentId !== null) {
                $w[] = 'l.sales_agent_id = ' . $b->add($c->agentId);
            }
            if ($c->courseId !== null) {
                $w[] = 'l.course_id = ' . $b->add($c->courseId);
            }
            return $w;
        };
        /** agent id → [won, lost] closed in the period. */
        $closed = function (Period $p) use ($leadConds): array {
            $out = [];
            foreach (['converted_at' => 0, 'lost_at' => 1] as $col => $i) {
                $b = new SqlParams();
                $w = $leadConds($b);
                $w[] = $p->sql("l.{$col}", $b);
                foreach (ReportService::pairs("SELECT l.sales_agent_id AS k, COUNT(*) AS v FROM sales_leads l WHERE " . implode(' AND ', $w) . ' GROUP BY l.sales_agent_id', $b) as $k => $v) {
                    $out[$k] ??= [0, 0];
                    $out[$k][$i] = (int) $v;
                }
            }
            return $out;
        };
        $winRate = function (Period $p, ?string $agent = null) use ($closed): float {
            $rows = $closed($p);
            if ($agent !== null) {
                $rows = isset($rows[$agent]) ? [$rows[$agent]] : [];
            }
            $won = array_sum(array_column($rows, 0));
            return Compare::pct($won, $won + array_sum(array_column($rows, 1)));
        };
        $targets = fn (Period $p) => $this->targets($p);
        $target = fn (Period $p) => array_reduce($targets($p), static fn ($s, $v) => bcadd($s, $v, 2), '0');

        // Per agent.
        $cashBy = ReportService::cash($c, $this->cur, 'so.sales_agent_id', ['agentOnly' => true]);
        $prevBy = $this->prev ? ReportService::cash($c, $this->prev, 'so.sales_agent_id', ['agentOnly' => true]) : [];
        $tByAgent = $targets($this->cur);
        $b = new SqlParams();
        $w = $leadConds($b);
        $w[] = $this->cur->sql('l.created_at', $b);
        $leadsBy = ReportService::pairs('SELECT l.sales_agent_id AS k, COUNT(*) AS v FROM sales_leads l WHERE ' . implode(' AND ', $w) . ' GROUP BY l.sales_agent_id', $b);
        $closedCur = $closed($this->cur);
        $b = new SqlParams();
        $aw = ["r.slug = 'sales_agent'", 'u.deleted_at IS NULL'];
        if ($c->agentId !== null) {
            $aw[] = 'u.id = ' . $b->add($c->agentId);
        }
        $performance = [];
        foreach (DB::all('SELECT u.id, u.full_name, u.status, p.agent_code FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN sales_agent_profiles p ON p.user_id = u.id WHERE ' . implode(' AND ', $aw), $b->all()) as $a) {
            $id = (string) $a['id'];
            $rev = $cashBy[$id]['net'] ?? '0';
            if ($a['status'] !== 'active' && !isset($cashBy[$id]) && !isset($leadsBy[$id])) {
                continue;
            }
            $t = $tByAgent[$id] ?? '0';
            [$won, $lost] = $closedCur[$id] ?? [0, 0];
            $performance[] = [
                'id' => (string) ($a['agent_code'] ?? $id), 'name' => $a['full_name'],
                'revenue' => round((float) $rev, 2), 'previousRevenue' => $this->prev ? round((float) ($prevBy[$id]['net'] ?? 0), 2) : null,
                'target' => round((float) $t, 2), 'attainment' => Compare::pct($rev, $t),
                'deals' => (int) ($cashBy[$id]['orders'] ?? 0), 'leads' => (int) ($leadsBy[$id] ?? 0), 'winRate' => Compare::pct($won, $won + $lost),
            ];
        }
        usort($performance, static fn ($x, $y) => $y['revenue'] <=> $x['revenue']);
        return [
            'metrics' => [
                $this->metric('Agent revenue', fn ($p) => $cash($p)['net'], 'currency', 'Net revenue from sales-agent orders'),
                $this->metric('Deals won', fn ($p) => $cash($p)['orders'], 'number', 'Agent orders with a payment'),
                $this->metric('Win rate', fn ($p) => $winRate($p), 'percent', 'Closed leads that converted'),
                $this->metric('Target attainment', fn ($p) => Compare::pct($cash($p)['net'], $target($p)), 'percent', 'Revenue ÷ revenue targets for the period'),
            ],
            'trend' => $this->points(fn ($p) => $this->cashByDay($p, 'net', ['agentOnly' => true])),
            'performance' => $performance,
        ];
    }

    /**
     * Monthly revenue targets prorated to the days of the period (all time = every target to date).
     * @return array<string, string> agent id → target
     */
    private function targets(Period $p): array
    {
        $b = new SqlParams();
        $w = ["t.metric = 'revenue'"];
        if ($this->c->agentId !== null) {
            $w[] = 't.sales_agent_id = ' . $b->add($this->c->agentId);
        }
        $out = [];
        foreach (DB::all('SELECT t.sales_agent_id, t.period, t.target FROM sales_targets t WHERE ' . implode(' AND ', $w), $b->all()) as $t) {
            $start = $t['period'] . '-01';
            $end = Dates::addDays(Dates::monthStart($start, 1), -1);
            if ($p->isAll()) {
                $share = $start <= Dates::today() ? '1' : '0';
            } else {
                $from = max($start, (string) $p->from);
                $to = min($end, (string) $p->to);
                if ($from > $to) {
                    continue;
                }
                $days = (int) substr($end, 8, 2);
                $overlap = Period::between($from, $to)->days();
                $share = bcdiv((string) $overlap, (string) $days, 8);
            }
            $k = (string) $t['sales_agent_id'];
            $out[$k] = bcadd($out[$k] ?? '0', bcmul(Compare::dec($t['target']), $share, 8), 2);
        }
        return $out;
    }

    private function commissions(): array
    {
        $c = $this->c;
        $live = function (Period $p, ?string $source = null) use ($c): string {
            $b = new SqlParams();
            $w = ReportService::commissionConds($c, $b, false);
            if ($source !== null) {
                $w[] = 'c.source_type = ' . $b->add($source);
            }
            $w[] = $p->sql('c.earned_at', $b);
            return Compare::dec(DB::value('SELECT ROUND(COALESCE(SUM(' . ReportService::LIVE . '), 0), 2) FROM commissions c WHERE ' . implode(' AND ', $w), $b->all()));
        };
        $paidOut = function (Period $p) use ($c): string {
            $b = new SqlParams();
            $w = ReportService::payoutConds($c, $b, false);
            $w[] = "pr.status = 'paid'";
            $w[] = $p->sql('pr.paid_at', $b);
            if ($c->channel !== null) {
                $w[] = $c->channel === 'direct' ? '1 = 0' : 'pr.owner_type = ' . $b->add($c->channel);
            }
            return Compare::dec(DB::value('SELECT ROUND(COALESCE(SUM(pr.amount), 0), 2) FROM payout_requests pr WHERE ' . implode(' AND ', $w), $b->all()));
        };
        $trend = $this->points(fn ($p) => $this->commissionByDay($p, null));
        $aff = Period::fill($this->commissionByDay($this->cur, 'affiliate'), $this->buckets);
        $agt = Period::fill($this->commissionByDay($this->cur, 'sales_agent'), $this->buckets);
        foreach ($trend as $i => &$pt) {
            $pt['affiliate'] = round((float) $aff[$i], 2);
            $pt['agent'] = round((float) $agt[$i], 2);
        }
        unset($pt);
        $labels = array_column(ReportContext::statuses()['commissions'], 'label', 'id');
        return [
            'metrics' => [
                $this->metric('Commission earned', fn ($p) => $live($p), 'currency', 'Stored commission, cancelled / reversed excluded'),
                $this->metric('Commission rate', fn ($p) => Compare::pct($live($p), ReportService::cashTotals($c, $p)['net']), 'percent', 'Of net revenue', true),
                $this->metric('Paid out', $paidOut, 'currency', 'Payouts paid to partners'),
                $this->metric('Affiliate share', fn ($p) => Compare::pct($live($p, 'affiliate'), $live($p)), 'percent', 'Of commission earned'),
            ],
            'trend' => $trend,
            'byStatus' => $this->items(function (Period $p) use ($c, $labels) {
                $b = new SqlParams();
                $w = ReportService::commissionConds($c, $b, false);
                $w[] = $p->sql('c.earned_at', $b);
                $out = [];
                foreach (ReportService::pairs("SELECT c.status AS k, SUM(CASE WHEN c.status IN ('pending', 'available', 'paid') THEN c.amount - c.reversed_amount ELSE c.amount END) AS v FROM commissions c WHERE " . implode(' AND ', $w) . ' GROUP BY c.status', $b) as $k => $v) {
                    $out[$labels[$k] ?? (string) $k] = $v;
                }
                return $out;
            }, 5),
        ];
    }

    /** Cash rows keyed by id → label => decimal sum of one field. */
    private static function sumBy(array $rows, string $field, array $labels): array
    {
        $out = [];
        foreach ($rows as $k => $r) {
            $label = $labels[$k] ?? (string) $k;
            $out[$label] = bcadd($out[$label] ?? '0', (string) $r[$field], 2);
        }
        return $out;
    }
}
