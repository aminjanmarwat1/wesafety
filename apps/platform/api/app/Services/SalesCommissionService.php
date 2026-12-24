<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;
use App\Helpers\Dates;
use App\Helpers\Money;
use App\Helpers\Str;

/**
 * Sales agent commissions — rows in the shared `commissions` table with source_type
 * 'sales_agent' (affiliate_id / referral_id always NULL), calculated independently of any
 * affiliate commission on the same order.
 *
 *   order paid in full (confirmed) → one commission per order item for the agent who sold it
 *   basis = unit price × quantity − discount (tax excluded), rate = the agent's rate recorded
 *   on the sale (sales_orders.commission_rate) — a snapshot, never recalculated
 *   pending (validation days) → available (CommissionService::releaseDue) → wallet credit
 *   refunds reduce it pro rata, a full refund / cancellation voids it (CommissionService::applyOrderState)
 *
 * Idempotent: uq_commissions_item (order_item_id, source_type) allows exactly one sales
 * commission per item, so a repeated or concurrent payment confirmation creates nothing new.
 * Never marked paid automatically — payouts pay out wallet money, not commissions.
 */
final class SalesCommissionService
{
    private const PAID_ORDER = ['confirmed', 'completed'];

    private const COLUMNS = "SELECT c.*, o.order_number, o.placed_at, o.status AS order_status, o.payment_status, o.total AS order_total,
                   s.student_code, s.full_name AS student_name, s.email AS student_email, s.phone AS student_phone, co.title AS course_title,
                   so.lead_id
              FROM commissions c
              JOIN orders o ON o.id = c.order_id
              LEFT JOIN sales_orders so ON so.order_id = o.id
              LEFT JOIN students s ON s.id = c.student_id
              LEFT JOIN courses co ON co.id = c.course_id";

    // ------------------------------------------------------------------ generation (backend only)

    /** Called by OrderService after every financial change, inside its transaction. */
    public static function syncOrder(Request $request, int $orderId): void
    {
        $so = DB::first('SELECT * FROM sales_orders WHERE order_id = ?', [$orderId]);
        if (!$so) {
            return;
        }
        $o = DB::first('SELECT * FROM orders WHERE id = ? FOR UPDATE', [$orderId]);
        if (in_array($o['status'], self::PAID_ORDER, true)) {
            self::createForOrder($request, $o, $so);
            EnrollmentService::activateForOrder($request, $orderId);
        } elseif (in_array($o['status'], ['cancelled', 'refunded'], true)) {
            EnrollmentService::cancelPendingForOrder($request, $orderId, "Order {$o['order_number']} {$o['status']}");
        }
        foreach (DB::all("SELECT * FROM commissions WHERE order_id = ? AND source_type = 'sales_agent' ORDER BY id FOR UPDATE", [$orderId]) as $c) {
            $adjustmentId = CommissionService::applyOrderState($request, $c, $o);
            WalletService::syncCommission($request, (int) $c['id'], $adjustmentId);
        }
    }

    /** @param array<string, mixed> $o locked order row @param array<string, mixed> $so its sales attribution */
    private static function createForOrder(Request $request, array $o, array $so): void
    {
        $agent = DB::first('SELECT u.id, u.full_name, u.email, u.phone, u.deleted_at, p.agent_code, p.commission_rate FROM users u
                              LEFT JOIN sales_agent_profiles p ON p.user_id = u.id WHERE u.id = ?', [(int) $so['sales_agent_id']]);
        if (!$agent || $agent['deleted_at'] !== null) {
            return;
        }
        // An agent never earns on their own purchase.
        $student = DB::first('SELECT email, phone FROM students WHERE id = ?', [(int) $o['student_id']]);
        $digits = static fn (?string $p): string => substr((string) preg_replace('/\D/', '', (string) $p), -10);
        if (!$student || strcasecmp((string) $student['email'], (string) $agent['email']) === 0
            || ($digits($student['phone']) !== '' && $digits($student['phone']) === $digits($agent['phone']))) {
            if (!DB::value("SELECT 1 FROM user_activity_logs WHERE action = 'sales.self_sale' AND target_type = 'order' AND target_id = ?", [(int) $o['id']])) {
                ActivityLogger::log($request, 'sales.self_sale', "No sales commission on {$o['order_number']}: the customer is the agent", (int) $o['id'], [], null, 'order');
            }
            return;
        }
        $rate = $so['commission_rate'] !== null ? Money::of($so['commission_rate']) : SalesService::rateOf((int) $agent['id']);
        // 'agent_rate' when the agent has their own rate, 'default' when the programme default applied.
        $source = $agent['commission_rate'] !== null ? 'agent_rate' : 'default';
        $earnedAt = $o['confirmed_at'] ?? DB::now();
        $days = SalesService::validationDays();
        $endsAt = Dates::dayBoundUtc(Dates::addDays(Dates::dayOf($earnedAt), $days));
        $items = DB::all('SELECT oi.*, c.title AS course_title FROM order_items oi JOIN courses c ON c.id = oi.course_id WHERE oi.order_id = ? ORDER BY oi.id', [(int) $o['id']]);
        foreach ($items as $item) {
            if (DB::value("SELECT 1 FROM commissions WHERE order_item_id = ? AND source_type = 'sales_agent'", [(int) $item['id']])) {
                continue; // already earned — never twice
            }
            $basis = Money::sub(Money::mul(Money::of($item['unit_price']), (string) (int) $item['quantity']), Money::of($item['discount']));
            $amount = Money::percent($basis, $rate);
            if (!Money::isPositive($amount)) {
                continue;
            }
            try {
                DB::query(
                    "INSERT INTO commissions (uuid, beneficiary_user_id, source_type, affiliate_id, referral_id, order_id, order_item_id, student_id, course_id,
                            commission_rule_id, rule_source, rule_name, rate_type, base_amount, rate, amount, reversed_amount, currency, status,
                            earned_at, validation_days, validation_ends_at, created_by, updated_by)
                     VALUES (?, ?, 'sales_agent', NULL, NULL, ?, ?, ?, ?, NULL, ?, ?, 'percent', ?, ?, ?, 0, ?, 'pending', ?, ?, ?, ?, ?)",
                    [Str::uuid(), (int) $agent['id'], (int) $o['id'], (int) $item['id'], (int) $o['student_id'], (int) $item['course_id'], $source,
                        'Sales agent rate ' . rtrim(rtrim($rate, '0'), '.') . '% (at sale)', $basis, $rate, $amount, $o['currency'] ?: 'PKR', $earnedAt, $days, $endsAt,
                        $request->userId() ?: null, $request->userId() ?: null],
                );
            } catch (\PDOException $e) {
                if ($e->getCode() === '23000' && str_contains($e->getMessage(), 'uq_commissions_item')) {
                    continue; // created concurrently by another request — keep that one
                }
                throw $e;
            }
            $id = DB::lastId();
            ActivityLogger::log($request, 'commissions.created',
                CommissionService::number($id) . ' — PKR ' . number_format((float) $amount, 2) . " sales commission for {$agent['full_name']} ({$agent['agent_code']}) on {$o['order_number']}, {$rate}% of PKR " . number_format((float) $basis, 2),
                $id, ['order' => $o['order_number'], 'item' => (int) $item['id'], 'basis' => $basis, 'rate' => $rate, 'amount' => $amount, 'source' => 'sales_agent'], null, 'commission');
            if ($so['lead_id']) {
                SalesService::activity($request, (int) $so['lead_id'], (int) $agent['id'], 'payment', "Paid in full — {$o['order_number']}",
                    'Commission PKR ' . number_format((float) $amount, 0) . ' pending for ' . $days . ' days');
            }
        }
    }

    // ------------------------------------------------------------------ portal (the agent's own)

    /** GET /api/sales/commissions */
    public static function list(Request $request): array
    {
        $agent = SalesService::agentId($request);
        CommissionService::releaseDue($request);
        [$from, $to, $label] = SalesService::listRange($request);
        $base = ["c.source_type = 'sales_agent'", 'c.beneficiary_user_id = ?'];
        $params = [$agent];
        if ($from !== null) {
            $base[] = 'o.placed_at BETWEEN ? AND ?';
            array_push($params, $from, $to);
        }
        $window = self::windowSql();
        $agg = DB::first(
            "SELECT COUNT(*) AS n, COALESCE(SUM(c.base_amount), 0) AS sales,
                    COALESCE(SUM(c.status = 'pending'), 0) AS pend_n, COALESCE(SUM(CASE WHEN c.status = 'pending' THEN c.amount - c.reversed_amount END), 0) AS pend,
                    COALESCE(SUM(c.status = 'pending' AND {$window}), 0) AS rw_n, COALESCE(SUM(CASE WHEN c.status = 'pending' AND {$window} THEN c.amount - c.reversed_amount END), 0) AS rw,
                    COALESCE(SUM(c.status = 'available'), 0) AS av_n, COALESCE(SUM(CASE WHEN c.status = 'available' THEN c.amount - c.reversed_amount END), 0) AS av,
                    COALESCE(SUM(c.status = 'paid'), 0) AS pd_n, COALESCE(SUM(CASE WHEN c.status = 'paid' THEN c.amount - c.reversed_amount END), 0) AS pd,
                    COALESCE(SUM(c.status = 'cancelled'), 0) AS rj_n, COALESCE(SUM(CASE WHEN c.status = 'cancelled' THEN c.amount END), 0) AS rj,
                    COALESCE(SUM(c.status = 'reversed'), 0) AS rv_n, COALESCE(SUM(CASE WHEN c.status = 'reversed' THEN c.amount END), 0) AS rv
               FROM commissions c JOIN orders o ON o.id = c.order_id WHERE " . implode(' AND ', $base),
            $params,
        ) ?? [];
        $where = $base;
        $wp = $params;
        $status = (string) $request->query('status', 'all');
        $map = ['pending' => 'pending', 'available' => 'available', 'paid' => 'paid', 'rejected' => 'cancelled', 'reversed' => 'reversed'];
        if (isset($map[$status])) {
            $where[] = 'c.status = ?';
            $wp[] = $map[$status];
        }
        $stage = (string) $request->query('stage', 'all');
        if ($stage === 'refund_window') {
            $where[] = "c.status = 'pending' AND {$window}";
        } elseif ($stage === 'validation') {
            $where[] = "c.status = 'pending' AND NOT {$window}";
        }
        if (($q = trim((string) $request->query('q', ''))) !== '') {
            $like = '%' . addcslashes($q, '\\%_') . '%';
            $parts = ['o.order_number LIKE ?', 's.full_name LIKE ?', 's.student_code LIKE ?', 'co.title LIKE ?'];
            array_push($wp, $like, $like, $like, $like);
            if (($cid = CommissionService::idFrom($q)) !== null) {
                $parts[] = 'c.id = ?';
                $wp[] = $cid;
            }
            $where[] = '(' . implode(' OR ', $parts) . ')';
        }
        $sqlWhere = implode(' AND ', $where);
        $total = (int) DB::value("SELECT COUNT(*) FROM commissions c JOIN orders o ON o.id = c.order_id LEFT JOIN students s ON s.id = c.student_id LEFT JOIN courses co ON co.id = c.course_id WHERE {$sqlWhere}", $wp);
        ['page' => $page, 'per' => $per] = SalesService::paging($request);
        $page = min($page, max(1, (int) ceil($total / $per)));
        $rows = DB::all(self::COLUMNS . " WHERE {$sqlWhere} ORDER BY o.placed_at DESC, c.id DESC LIMIT {$per} OFFSET " . (($page - 1) * $per), $wp);
        $w = WalletService::getOrCreateSalesWallet($request, $agent);
        $pair = static fn ($n, $a) => ['count' => (int) $agg[$n], 'amount' => (float) $agg[$a]];
        return [
            'rangeLabel' => $label,
            'kpis' => [
                'earned' => round((float) $agg['pend'] + (float) $agg['av'] + (float) $agg['pd'], 2),
                'pending' => (float) $agg['pend'], 'pendingCount' => (int) $agg['pend_n'],
                'available' => (float) $agg['av'], 'availableCount' => (int) $agg['av_n'],
                'walletBalance' => (float) $w['available_balance'],
                'paid' => (float) $agg['pd'], 'paidCount' => (int) $agg['pd_n'],
                'rejected' => (float) $agg['rj'], 'reversed' => (float) $agg['rv'],
            ],
            'flow' => [
                'sales' => ['count' => (int) $agg['n'], 'amount' => (float) $agg['sales']],
                'refundWindow' => $pair('rw_n', 'rw'),
                'validation' => ['count' => (int) $agg['pend_n'] - (int) $agg['rw_n'], 'amount' => round((float) $agg['pend'] - (float) $agg['rw'], 2)],
                'available' => $pair('av_n', 'av'),
                'paid' => $pair('pd_n', 'pd'),
                'rejected' => $pair('rj_n', 'rj'),
                'reversed' => $pair('rv_n', 'rv'),
            ],
            'total' => $total,
            'rows' => array_map([self::class, 'row'], $rows),
        ];
    }

    /** GET /api/sales/commissions/{COM-…} */
    public static function show(Request $request, string $public): array
    {
        $agent = SalesService::agentId($request);
        CommissionService::releaseDue($request);
        $id = CommissionService::idFrom($public) ?? 0;
        $c = DB::first(self::COLUMNS . " WHERE c.id = ? AND c.source_type = 'sales_agent' AND c.beneficiary_user_id = ?", [$id, $agent]);
        if (!$c) {
            throw HttpException::notFound('Commission not found.');
        }
        $row = self::row($c);
        $windowEnds = self::windowEnds($c);
        $now = gmdate('Y-m-d H:i:s');
        $t = [];
        $add = static function (string $at, string $title, ?string $detail, string $tone, bool $upcoming = false) use (&$t, $row): void {
            $t[] = ['id' => $row['id'] . '-' . count($t), 'at' => $at, 'title' => $title, 'detail' => $detail, 'tone' => $tone, 'upcoming' => $upcoming];
        };
        $add(AuthService::iso($c['placed_at']), 'Sale recorded', "{$c['order_number']} · " . SalesService::pkr($c['order_total']), 'default');
        $add(AuthService::iso($c['earned_at']), 'Paid in full', 'Commission ' . SalesService::pkr($c['amount']) . " pending ({$c['rate']}% of " . SalesService::pkr($c['base_amount']) . ')', 'success');
        foreach (DB::all('SELECT amount, reason, created_at FROM commission_adjustments WHERE commission_id = ? ORDER BY id', [(int) $c['id']]) as $j) {
            $add(AuthService::iso($j['created_at']), 'Reduced after a refund', SalesService::pkr($j['amount']) . ' · ' . $j['reason'], 'warning');
        }
        if (in_array($c['status'], ['cancelled', 'reversed'], true)) {
            $at = AuthService::iso($c['cancelled_at'] ?? $c['reversed_at'] ?? $c['updated_at']);
            $add($at, $c['status'] === 'reversed' ? 'Commission reversed' : 'Commission rejected', $c['status_reason'], 'danger');
        } else {
            $windowDone = $now >= $windowEnds;
            $add(AuthService::iso($windowEnds), $windowDone ? 'Refund window closed' : 'Refund window closes', SalesService::refundWindowDays() . ' days for the customer to cancel', $windowDone ? 'success' : 'default', !$windowDone);
            $validated = in_array($c['status'], ['available', 'paid'], true);
            $add(AuthService::iso($c['available_at'] ?? $c['validation_ends_at']), $validated ? 'Validated · credited to your wallet' : 'Validation · becomes available', 'Payment and enrolment checked',
                $validated ? 'success' : 'default', !$validated);
            if ($validated) {
                $add(AuthService::iso($now), 'In your wallet', 'Paid out with your next payout request', 'default', true);
            }
        }
        usort($t, static fn ($a, $b) => strcmp((string) $a['at'], (string) $b['at']) ?: ((int) $a['upcoming'] - (int) $b['upcoming']));
        $order = SalesOrderService::forOrderIds($agent, [(int) $c['order_id']]);
        return [
            'row' => $row,
            'order' => $order[0] ?? null,
            'customer' => ['name' => $c['student_name'], 'phone' => (string) $c['student_phone'], 'email' => $c['student_email']],
            'refundWindowEnds' => AuthService::iso($windowEnds),
            'timeline' => $t,
        ];
    }

    /** SQL: a pending commission still inside the customer's refund window. */
    private static function windowSql(): string
    {
        return '(c.earned_at > UTC_TIMESTAMP() - INTERVAL ' . SalesService::refundWindowDays() . ' DAY)';
    }

    private static function windowEnds(array $c): string
    {
        return gmdate('Y-m-d H:i:s', strtotime((string) $c['earned_at'] . ' UTC') + SalesService::refundWindowDays() * 86400);
    }

    public static function portalStatus(string $status): string
    {
        return $status === 'cancelled' ? 'rejected' : $status;
    }

    /** @param array<string, mixed> $c row from COLUMNS */
    public static function row(array $c): array
    {
        $live = in_array($c['status'], CommissionService::LIVE, true);
        $pendingStage = gmdate('Y-m-d H:i:s') < self::windowEnds($c) ? 'refund_window' : 'validation';
        return [
            'id' => CommissionService::number((int) $c['id']),
            'orderId' => $c['order_number'],
            'customerId' => (string) $c['student_code'],
            'customer' => (string) $c['student_name'],
            'course' => (string) $c['course_title'],
            'orderAmount' => (float) $c['base_amount'],
            'rate' => (float) $c['rate'],
            'commission' => (float) ($live ? Money::sub(Money::of($c['amount']), Money::of($c['reversed_amount'])) : Money::of($c['amount'])),
            'status' => self::portalStatus($c['status']),
            'stage' => $c['status'] === 'pending' ? $pendingStage : self::portalStatus($c['status']),
            'date' => AuthService::iso($c['placed_at']),
            'availableAt' => AuthService::iso($c['available_at'] ?? $c['validation_ends_at']),
            'paidAt' => AuthService::iso($c['paid_at']),
            'payoutId' => null,
        ];
    }

    /**
     * Totals of an agent's sales commissions (staff views), optionally earned in [from, to).
     * @return array{earned: float, onHold: float, payable: float, paid: float, reversed: float}
     */
    public static function summary(?int $agent, ?string $from = null, ?string $to = null): array
    {
        $where = ["source_type = 'sales_agent'"];
        $params = [];
        if ($agent !== null) {
            $where[] = 'beneficiary_user_id = ?';
            $params[] = $agent;
        }
        if ($from !== null) {
            $where[] = 'earned_at >= ? AND earned_at < ?';
            array_push($params, $from, $to);
        }
        $r = DB::first(
            "SELECT COALESCE(SUM(CASE WHEN status IN ('pending','available','paid') THEN amount - reversed_amount END), 0) AS earned,
                    COALESCE(SUM(CASE WHEN status = 'pending' THEN amount - reversed_amount END), 0) AS on_hold,
                    COALESCE(SUM(CASE WHEN status = 'available' THEN amount - reversed_amount END), 0) AS payable,
                    COALESCE(SUM(CASE WHEN status = 'paid' THEN amount - reversed_amount END), 0) AS paid,
                    COALESCE(SUM(CASE WHEN status IN ('cancelled','reversed') THEN amount END), 0) AS reversed
               FROM commissions WHERE " . implode(' AND ', $where),
            $params,
        ) ?? [];
        return ['earned' => (float) $r['earned'], 'onHold' => (float) $r['on_hold'], 'payable' => (float) $r['payable'], 'paid' => (float) $r['paid'], 'reversed' => (float) $r['reversed']];
    }
}
