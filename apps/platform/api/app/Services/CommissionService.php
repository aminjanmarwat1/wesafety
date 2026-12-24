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
use App\Middleware\PermissionMiddleware;
use App\Models\ActivityLog;

/**
 * Commissions: the single place that turns paid, attributed order items into commissions and
 * keeps them in step with refunds, cancellations and referral reviews.
 *
 *   payment confirmed → OrderService::recalculate → syncOrder → one commission per order item
 *
 * Lifecycle: pending (validation period) → available → paid (future payouts module only).
 * Off the path: cancelled (voided before it became available — order cancelled, referral
 * rejected, or staff) and reversed (refunded in full, or clawed back by staff).
 *
 * Money: bcmath strings only (App\Helpers\Money). The amount is a snapshot of the rule/rate at
 * the time the order was paid; partial refunds are recorded as commission_adjustments and
 * reduce the payable amount pro rata, never below zero and never beyond the original amount.
 *
 * Wallets: after every change, WalletService::syncCommission() runs in the same transaction —
 * it credits the wallet when a commission becomes available and reverses what was credited
 * when it's refunded or voided (idempotent; pending commissions only move pending_balance).
 */
final class CommissionService
{
    public const STATUSES = ['pending', 'available', 'paid', 'cancelled', 'reversed'];
    public const LIVE = ['pending', 'available', 'paid'];
    public const LABELS = ['pending' => 'Pending', 'available' => 'Available', 'paid' => 'Paid', 'cancelled' => 'Cancelled', 'reversed' => 'Reversed'];
    private const PAID_ORDER = ['confirmed', 'completed'];

    private const COLUMNS = "SELECT c.*, o.order_number, o.status AS order_status, o.payment_status, o.total AS order_total,
                   o.amount_paid AS order_paid, o.amount_refunded AS order_refunded, o.placed_at, o.confirmed_at AS order_confirmed_at,
                   a.partner_code, a.status AS affiliate_status, au.full_name AS affiliate_name,
                   s.student_code, s.full_name AS student_name, s.email AS student_email,
                   co.code AS course_code, co.title AS course_title,
                   rf.status AS referral_status, rf.registered_at AS referral_registered_at, rf.clicked_at AS referral_clicked_at,
                   o.attributed_at, l.code AS link_code, l.name AS link_name
              FROM commissions c
              JOIN orders o ON o.id = c.order_id
              JOIN affiliates a ON a.id = c.affiliate_id
              JOIN users au ON au.id = a.user_id
              LEFT JOIN students s ON s.id = c.student_id
              LEFT JOIN courses co ON co.id = c.course_id
              LEFT JOIN referrals rf ON rf.id = c.referral_id
              LEFT JOIN affiliate_links l ON l.id = rf.affiliate_link_id";

    public static function number(int $id): string
    {
        return sprintf('COM-%06d', $id);
    }

    public static function idFrom(string $public): ?int
    {
        return preg_match('/^COM-(\d{1,12})$/i', trim($public), $m) ? (int) $m[1] : null;
    }

    public static function validationDays(): int
    {
        return (int) Config::get('app.commissions.validation_days', 14);
    }

    // ------------------------------------------------------------------ generation (backend only)

    /**
     * Called by OrderService after every financial change (payment, refund, cancel, complete).
     * Creates the missing commissions of an eligible paid order and applies refunds and
     * cancellations to existing ones. Idempotent: running it twice changes nothing.
     */
    public static function syncOrder(Request $request, int $orderId): void
    {
        $o = DB::first('SELECT * FROM orders WHERE id = ? FOR UPDATE', [$orderId]);
        if (!$o) {
            return;
        }
        if (in_array($o['status'], self::PAID_ORDER, true) && $o['affiliate_id'] !== null && $o['referral_id'] !== null) {
            self::createForOrder($request, $o);
        }
        foreach (DB::all("SELECT * FROM commissions WHERE order_id = ? AND source_type = 'affiliate' ORDER BY id FOR UPDATE", [$orderId]) as $c) {
            $adjustmentId = self::applyOrderState($request, $c, $o);
            WalletService::syncCommission($request, (int) $c['id'], $adjustmentId);
        }
    }

    /** Every attributed order (backfill / repair). Returns how many commissions were created. */
    public static function syncAll(Request $request): int
    {
        $before = (int) DB::value('SELECT COUNT(*) FROM commissions');
        foreach (DB::all("SELECT id FROM orders WHERE affiliate_id IS NOT NULL AND referral_id IS NOT NULL ORDER BY id") as $row) {
            DB::transaction(fn () => self::syncOrder($request, (int) $row['id']));
        }
        self::releaseDue($request, true);
        return (int) DB::value('SELECT COUNT(*) FROM commissions') - $before;
    }

    /** @param array<string, mixed> $o locked order row */
    private static function createForOrder(Request $request, array $o): void
    {
        $ref = DB::first(
            'SELECT r.*, a.status AS affiliate_status, a.partner_type, a.commission_rate AS affiliate_rate, a.user_id AS affiliate_user_id,
                    a.partner_code, u.email AS affiliate_email, u.phone AS affiliate_phone, u.full_name AS affiliate_name
               FROM referrals r JOIN affiliates a ON a.id = r.affiliate_id JOIN users u ON u.id = a.user_id WHERE r.id = ?',
            [(int) $o['referral_id']],
        );
        // Eligibility: the order's own attribution, a live (not rejected/expired) referral for the same
        // affiliate and learner, an affiliate whose account still exists (suspension keeps historical
        // attribution; inactive/rejected accounts earn nothing new), and no self-referral.
        if (!$ref || (int) $ref['affiliate_id'] !== (int) $o['affiliate_id'] || (int) $ref['student_id'] !== (int) $o['student_id']
            || !in_array($ref['status'], ReferralService::LIVE, true) || !in_array($ref['affiliate_status'], ['active', 'suspended'], true)) {
            return;
        }
        $student = DB::first('SELECT email, phone FROM students WHERE id = ?', [(int) $o['student_id']]);
        $digits = static fn (?string $p): string => substr((string) preg_replace('/\D/', '', (string) $p), -10);
        if (!$student || strcasecmp((string) $student['email'], (string) $ref['affiliate_email']) === 0
            || ($digits($student['phone']) !== '' && $digits($student['phone']) === $digits($ref['affiliate_phone']))) {
            return;
        }
        $earnedAt = $o['confirmed_at'] ?? DB::now();
        $day = Dates::dayOf($earnedAt);
        $days = self::validationDays();
        $endsAt = Dates::dayBoundUtc(Dates::addDays($day, $days));
        $affiliate = ['id' => (int) $ref['affiliate_id'], 'partner_type' => $ref['partner_type'], 'commission_rate' => $ref['affiliate_rate'], 'name' => $ref['affiliate_name']];
        $items = DB::all(
            'SELECT oi.*, c.category_id, c.commission_rate AS course_rate, c.title AS course_title
               FROM order_items oi JOIN courses c ON c.id = oi.course_id WHERE oi.order_id = ? ORDER BY oi.id',
            [(int) $o['id']],
        );
        foreach ($items as $item) {
            if (DB::value("SELECT 1 FROM commissions WHERE order_item_id = ? AND source_type = 'affiliate'", [(int) $item['id']])) {
                continue; // already earned — never twice
            }
            // Basis: what was actually charged for the item (historical unit price × quantity − discount),
            // excluding tax — never the course's current price.
            $basis = Money::sub(Money::mul(Money::of($item['unit_price']), (string) (int) $item['quantity']), Money::of($item['discount']));
            if (!Money::isPositive($basis)) {
                continue;
            }
            $course = ['id' => (int) $item['course_id'], 'category_id' => $item['category_id'], 'commission_rate' => $item['course_rate'], 'title' => $item['course_title']];
            $res = CommissionRuleService::resolve($affiliate, $course, $day);
            if ($res['winner'] === null) {
                ActivityLogger::log($request, 'commissions.rule_conflict',
                    "No commission for {$o['order_number']} ({$item['course_title']}): {$res['conflict']['message']}",
                    (int) $o['id'], ['item' => (int) $item['id'], 'rules' => $res['conflict']['rules']], null, 'order');
                continue;
            }
            $w = $res['winner'];
            $amount = CommissionRuleService::apply($w, $basis, (int) $item['quantity']);
            if (!Money::isPositive($amount)) {
                continue;
            }
            try {
                DB::query(
                    "INSERT INTO commissions (uuid, beneficiary_user_id, source_type, affiliate_id, referral_id, order_id, order_item_id, student_id, course_id,
                            commission_rule_id, rule_source, rule_name, rate_type, base_amount, rate, amount, reversed_amount, currency, status,
                            earned_at, validation_days, validation_ends_at, created_by, updated_by)
                     VALUES (?, ?, 'affiliate', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'pending', ?, ?, ?, ?, ?)",
                    [Str::uuid(), (int) $ref['affiliate_user_id'], (int) $ref['affiliate_id'], (int) $ref['id'], (int) $o['id'], (int) $item['id'],
                        (int) $o['student_id'], (int) $item['course_id'], $w['ruleId'], $w['source'], mb_substr($w['name'], 0, 160), $w['rateType'],
                        $basis, $w['rate'], $amount, $o['currency'] ?: 'PKR', $earnedAt, $days, $endsAt, $request->userId() ?: null, $request->userId() ?: null],
                );
            } catch (\PDOException $e) {
                if ($e->getCode() === '23000' && str_contains($e->getMessage(), 'uq_commissions_item')) {
                    continue; // created concurrently by another request — keep that one
                }
                throw $e;
            }
            $id = DB::lastId();
            ActivityLogger::log($request, 'commissions.created',
                self::number($id) . " — PKR " . number_format((float) $amount, 2) . " for {$ref['affiliate_name']} ({$ref['partner_code']}) on {$o['order_number']}, "
                    . CommissionRuleService::summary($w['rateType'], $w['rate']) . ' of PKR ' . number_format((float) $basis, 2) . " ({$w['name']})",
                $id, ['order' => $o['order_number'], 'item' => (int) $item['id'], 'basis' => $basis, 'rate' => $w['rate'], 'rateType' => $w['rateType'],
                    'amount' => $amount, 'source' => $w['source'], 'rule' => $w['ruleId'] ? CommissionRuleService::number($w['ruleId']) : null], null, 'commission');
        }
    }

    /**
     * Refunds reduce a commission pro rata to what's left of the payment; a full refund reverses
     * it; a cancelled order voids it. Reversals only ever grow (refunds can't be undone).
     * @param array<string, mixed> $c locked commission row
     * @param array<string, mixed> $o locked order row
     * Shared by affiliate and sales agent commissions (SalesCommissionService).
     * @return int|null the refund adjustment it recorded (the wallet books its reversal against it)
     */
    public static function applyOrderState(Request $request, array $c, array $o): ?int
    {
        $id = (int) $c['id'];
        $adjustmentId = null;
        $amount = Money::of($c['amount']);
        $reversed = Money::of($c['reversed_amount']);
        $paid = Money::of($o['amount_paid']);
        $refunded = Money::min(Money::of($o['amount_refunded']), $paid);
        $remaining = Money::sub($paid, $refunded);
        $target = Money::isPositive($paid) ? Money::ratio($amount, $remaining, $paid) : '0.00';
        $needed = Money::max('0.00', Money::min($amount, Money::sub($amount, $target)));
        if (Money::cmp($needed, $reversed) > 0) {
            $delta = Money::sub($needed, $reversed);
            DB::query('UPDATE commissions SET reversed_amount = ?, updated_by = ? WHERE id = ?', [$needed, $request->userId() ?: null, $id]);
            DB::query(
                "INSERT INTO commission_adjustments (commission_id, type, amount, reversed_total, order_paid, order_refunded, reason, created_by)
                 VALUES (?, 'refund', ?, ?, ?, ?, ?, ?)",
                [$id, $delta, $needed, $paid, $refunded, "Order {$o['order_number']} refunds: PKR " . number_format((float) $refunded, 2) . ' of PKR ' . number_format((float) $paid, 2),
                    $request->userId() ?: null],
            );
            $adjustmentId = DB::lastId();
            if (Money::isPositive($target)) {
                ActivityLogger::log($request, 'commissions.adjusted',
                    self::number($id) . ' reduced by PKR ' . number_format((float) $delta, 2) . " after a partial refund on {$o['order_number']} — payable now PKR " . number_format((float) $target, 2),
                    $id, ['delta' => $delta, 'reversedTotal' => $needed, 'payable' => $target, 'orderRefunded' => $refunded], null, 'commission');
            }
            $reversed = $needed;
        }
        if (!in_array($c['status'], self::LIVE, true)) {
            return $adjustmentId;
        }
        if (!Money::isPositive(Money::sub($amount, $reversed))) {
            $why = $o['status'] === 'cancelled' ? "Order {$o['order_number']} cancelled" : "Order {$o['order_number']} refunded in full";
            self::transition($request, $c, 'reversed', $why, $o['status'] === 'cancelled' ? 'order_cancelled' : 'refund', 'commissions.reversed');
            return $adjustmentId;
        }
        if ($o['status'] === 'cancelled') {
            $to = $c['status'] === 'pending' ? 'cancelled' : 'reversed';
            self::transition($request, $c, $to, "Order {$o['order_number']} cancelled", 'order_cancelled', "commissions.{$to}");
        }
        return $adjustmentId;
    }

    /** Pending → available once the validation period is over (run once per request). */
    public static function releaseDue(Request $request, bool $force = false): void
    {
        static $done = false;
        if ($done && !$force) {
            return;
        }
        $done = true;
        $now = DB::now();
        $due = DB::all(
            "SELECT c.id, c.amount, c.reversed_amount, o.order_number FROM commissions c JOIN orders o ON o.id = c.order_id
              WHERE c.status = 'pending' AND c.validation_ends_at <= ? AND o.status IN ('confirmed', 'completed') AND c.amount > c.reversed_amount
              ORDER BY c.validation_ends_at LIMIT 500",
            [$now],
        );
        foreach ($due as $row) {
            DB::transaction(function () use ($request, $row, $now): void {
                $n = DB::query(
                    "UPDATE commissions SET status = 'available', available_at = GREATEST(validation_ends_at, created_at), status_reason = NULL
                      WHERE id = ? AND status = 'pending' AND validation_ends_at <= ?",
                    [(int) $row['id'], $now],
                )->rowCount();
                if ($n === 1) {
                    // The system did this, not whoever happened to open a page.
                    ActivityLog::insert(null, 'commissions.available', 'commissions',
                        self::number((int) $row['id']) . ' validated — PKR ' . number_format((float) Money::sub(Money::of($row['amount']), Money::of($row['reversed_amount'])), 2) . " available ({$row['order_number']})",
                        'commission', (int) $row['id'], ['by' => 'validation_period'], $request->ip(), $request->userAgent());
                    WalletService::syncCommission($request, (int) $row['id'], null, true);
                }
            });
        }
    }

    // ------------------------------------------------------------------ referral review

    /** A rejected referral voids its unpaid commissions (paid ones need a staff decision). */
    public static function voidForReferral(Request $request, int $refId, string $reason): void
    {
        foreach (DB::all("SELECT * FROM commissions WHERE referral_id = ? AND status IN ('pending', 'available') FOR UPDATE", [$refId]) as $c) {
            $to = $c['status'] === 'pending' ? 'cancelled' : 'reversed';
            self::transition($request, $c, $to, 'Referral ' . ReferralService::number($refId) . " rejected — {$reason}", 'referral', "commissions.{$to}");
            WalletService::syncCommission($request, (int) $c['id']);
        }
    }

    /** A restored referral gets its voided commissions back and any missed ones created. */
    public static function reinstateForReferral(Request $request, int $refId): void
    {
        foreach (DB::all("SELECT * FROM commissions WHERE referral_id = ? AND void_source = 'referral' AND status IN ('cancelled', 'reversed') FOR UPDATE", [$refId]) as $c) {
            self::reinstate($request, $c, 'Referral ' . ReferralService::number($refId) . ' restored');
            WalletService::syncCommission($request, (int) $c['id']);
        }
        foreach (DB::all('SELECT id FROM orders WHERE referral_id = ?', [$refId]) as $o) {
            self::syncOrder($request, (int) $o['id']);
        }
    }

    // ------------------------------------------------------------------ staff actions

    /** POST /api/commissions/{id}/approve — release a pending commission before its validation period ends. */
    public static function approve(Request $request, string $public): array
    {
        self::releaseDue($request);
        DB::transaction(function () use ($request, $public): void {
            $c = self::lockByPublic($public);
            $o = DB::first('SELECT order_number, status FROM orders WHERE id = ?', [(int) $c['order_id']]);
            if ($c['status'] !== 'pending') {
                throw HttpException::validation(['status' => 'Only pending commissions can be approved — this one is ' . self::LABELS[$c['status']] . '.'],
                    'Only pending commissions can be approved.');
            }
            if (!in_array($o['status'], self::PAID_ORDER, true)) {
                throw HttpException::validation(['status' => "Order {$o['order_number']} is {$o['status']}, so its commission can't be approved."], "The order isn't paid.");
            }
            $payable = Money::sub(Money::of($c['amount']), Money::of($c['reversed_amount']));
            if (!Money::isPositive($payable)) {
                throw HttpException::validation(['status' => 'Nothing is payable on this commission.'], 'Nothing is payable on this commission.');
            }
            $now = DB::now();
            DB::query("UPDATE commissions SET status = 'available', available_at = ?, approved_at = ?, approved_by = ?, status_reason = NULL, updated_by = ? WHERE id = ?",
                [$now, $now, $request->userId() ?: null, $request->userId() ?: null, (int) $c['id']]);
            ActivityLogger::log($request, 'commissions.approved', self::number((int) $c['id']) . ' approved early — PKR ' . number_format((float) $payable, 2) . ' available',
                (int) $c['id'], ['from' => 'pending', 'to' => 'available', 'payable' => $payable], null, 'commission');
            WalletService::syncCommission($request, (int) $c['id']);
        });
        return self::show($request, $public);
    }

    /**
     * POST /api/commissions/{id}/reverse {reason} — pending → cancelled, available → reversed,
     * paid → reversed (Super Admin only: the money has already left).
     */
    public static function reverse(Request $request, string $public): array
    {
        $reason = $request->str('reason');
        if ($reason === '' || mb_strlen($reason) > 255) {
            throw HttpException::validation(['reason' => $reason === '' ? 'Give a reason.' : 'Keep the reason under 255 characters.']);
        }
        DB::transaction(function () use ($request, $public, $reason): void {
            $c = self::lockByPublic($public);
            if (!in_array($c['status'], self::LIVE, true)) {
                throw HttpException::validation(['status' => 'This commission is already ' . strtolower(self::LABELS[$c['status']]) . '.'], 'This commission is already ' . strtolower(self::LABELS[$c['status']]) . '.');
            }
            if ($c['status'] === 'paid' && ($request->user['role_slug'] ?? '') !== 'super_admin') {
                throw HttpException::forbidden('This commission has been paid out — only a Super Admin can reverse it.');
            }
            $to = $c['status'] === 'pending' ? 'cancelled' : 'reversed';
            self::transition($request, $c, $to, $reason, 'manual', "commissions.{$to}");
            WalletService::syncCommission($request, (int) $c['id']);
        });
        return self::show($request, $public);
    }

    /** POST /api/commissions/{id}/restore — undo a staff or referral void (never a refund). */
    public static function restore(Request $request, string $public): array
    {
        DB::transaction(function () use ($request, $public): void {
            $c = self::lockByPublic($public);
            if (!in_array($c['status'], ['cancelled', 'reversed'], true) || !in_array($c['void_source'], ['manual', 'referral'], true)) {
                throw HttpException::validation(['status' => 'Only commissions cancelled or reversed by staff (or by a referral review) can be restored.'],
                    'This commission can\'t be restored.');
            }
            if (DB::value("SELECT 1 FROM referrals WHERE id = ? AND status = 'rejected'", [(int) $c['referral_id']])) {
                throw HttpException::validation(['status' => 'Its referral is rejected — restore the referral first.'], 'Its referral is rejected — restore the referral first.');
            }
            self::reinstate($request, $c, 'Restored by staff', true);
            WalletService::syncCommission($request, (int) $c['id']);
        });
        return self::show($request, $public);
    }

    /** Back to pending / available / paid after a void, if the order is still paid. */
    private static function reinstate(Request $request, array $c, string $why, bool $strict = false): void
    {
        $o = DB::first('SELECT order_number, status FROM orders WHERE id = ?', [(int) $c['order_id']]);
        $payable = Money::sub(Money::of($c['amount']), Money::of($c['reversed_amount']));
        if (!in_array($o['status'], self::PAID_ORDER, true) || !Money::isPositive($payable)) {
            if ($strict) {
                throw HttpException::validation(['status' => "Order {$o['order_number']} is no longer paid, so nothing can be restored."], 'The order is no longer paid.');
            }
            return;
        }
        $now = DB::now();
        $to = $c['paid_at'] !== null ? 'paid' : ($c['approved_at'] !== null || (string) $c['validation_ends_at'] <= $now ? 'available' : 'pending');
        DB::query(
            'UPDATE commissions SET status = ?, status_reason = NULL, void_source = NULL, cancelled_at = NULL, reversed_at = NULL,
                    available_at = ?, updated_by = ? WHERE id = ?',
            [$to, $to === 'pending' ? null : ($c['available_at'] ?? $now), $request->userId() ?: null, (int) $c['id']],
        );
        ActivityLogger::log($request, 'commissions.restored', self::number((int) $c['id']) . " restored to {$to} — {$why}", (int) $c['id'],
            ['from' => $c['status'], 'to' => $to], null, 'commission');
    }

    private static function transition(Request $request, array $c, string $to, string $reason, string $source, string $action): void
    {
        $now = DB::now();
        DB::query(
            'UPDATE commissions SET status = ?, status_reason = ?, void_source = ?, cancelled_at = ?, reversed_at = ?, updated_by = ? WHERE id = ?',
            [$to, mb_substr($reason, 0, 255), $source, $to === 'cancelled' ? $now : $c['cancelled_at'], $to === 'reversed' ? $now : $c['reversed_at'],
                $request->userId() ?: null, (int) $c['id']],
        );
        ActivityLogger::log($request, $action, self::number((int) $c['id']) . ' ' . strtolower(self::LABELS[$to]) . " — {$reason}", (int) $c['id'],
            ['from' => $c['status'], 'to' => $to, 'source' => $source, 'reason' => $reason], null, 'commission');
    }

    /** @return array<string, mixed> */
    private static function lockByPublic(string $public): array
    {
        $id = self::idFrom($public);
        $c = $id ? DB::first("SELECT * FROM commissions WHERE id = ? AND source_type = 'affiliate' FOR UPDATE", [$id]) : null;
        if (!$c) {
            throw HttpException::notFound('Commission not found.');
        }
        return $c;
    }

    // ------------------------------------------------------------------ queries

    /** GET /api/commissions (staff) and GET /api/affiliates/me/commissions (own). */
    public static function list(Request $request, ?array $own = null): array
    {
        self::releaseDue($request);
        [$where, $params] = self::filters($request, $own, false);
        $page = max(1, (int) ($request->query('page') ?? 1));
        $per = min(100, max(1, (int) ($request->query('per_page') ?? 10)));
        $dir = strtolower((string) $request->query('direction', 'desc')) === 'asc' ? 'ASC' : 'DESC';
        $sort = match ((string) $request->query('sort', 'date')) {
            'amount' => "c.base_amount {$dir}, c.id DESC",
            'commission' => "(CASE WHEN c.status IN ('pending', 'available', 'paid') THEN c.amount - c.reversed_amount ELSE 0 END) {$dir}, c.id DESC",
            'status' => "FIELD(c.status, 'pending', 'available', 'paid', 'reversed', 'cancelled') {$dir}, c.id DESC",
            'affiliate' => "au.full_name {$dir}, c.id DESC",
            'available' => "COALESCE(c.available_at, c.validation_ends_at) {$dir}, c.id DESC",
            default => "c.earned_at {$dir}, c.id {$dir}",
        };
        $sqlWhere = implode(' AND ', $where);
        $total = (int) DB::value(self::countSql() . " WHERE {$sqlWhere}", $params);
        $rows = DB::all(self::COLUMNS . " WHERE {$sqlWhere} ORDER BY {$sort} LIMIT {$per} OFFSET " . (($page - 1) * $per), $params);
        $filteredPayable = (float) DB::value(
            str_replace('SELECT COUNT(*)', "SELECT COALESCE(SUM(CASE WHEN c.status IN ('pending', 'available', 'paid') THEN c.amount - c.reversed_amount END), 0)", self::countSql()) . " WHERE {$sqlWhere}",
            $params,
        );
        return [
            'items' => array_map(static fn ($r) => self::present($r, $own !== null), $rows),
            'pagination' => ['page' => $page, 'perPage' => $per, 'total' => $total, 'totalPages' => max(1, (int) ceil($total / $per))],
            'stats' => self::stats($request, $own),
            'filteredPayable' => round($filteredPayable, 2),
            'validationDays' => self::validationDays(),
        ];
    }

    /** KPI buckets for the scope (staff: all / ?affiliate=; affiliate: own) and date range. */
    public static function stats(Request $request, ?array $own): array
    {
        [$where, $params] = self::filters($request, $own, true);
        $w = implode(' AND ', $where);
        $b = self::buckets($w, $params);
        $today = Dates::today();
        $month = Dates::monthStart($today);
        [$sw, $sp] = self::filters($request, $own, true, false);
        $sw = implode(' AND ', $sw);
        $payableIn = static fn (string $from, string $to) => round((float) DB::value(
            str_replace('SELECT COUNT(*)', "SELECT COALESCE(SUM(CASE WHEN c.status IN ('pending', 'available', 'paid') THEN c.amount - c.reversed_amount END), 0)", self::countSql())
                . " WHERE {$sw} AND c.earned_at BETWEEN ? AND ?",
            [...$sp, Dates::dayBoundUtc($from), Dates::dayBoundUtc($to, true)],
        ), 2);
        $months = [];
        for ($i = 11; $i >= 0; $i--) {
            $start = Dates::monthStart($today, -$i);
            $end = Dates::addDays(Dates::monthStart($start, 1), -1);
            $months[] = ['month' => substr($start, 0, 7), 'label' => gmdate('M y', strtotime($start)), 'amount' => $payableIn($start, $end)];
        }
        return $b + [
            'thisMonth' => $payableIn($month, $today),
            'previousMonth' => $payableIn(Dates::monthStart($today, -1), Dates::addDays($month, -1)),
            'months' => $months,
        ];
    }

    /** Money buckets for a WHERE clause over `commissions c` (+ the list joins). */
    public static function buckets(string $where, array $params): array
    {
        $row = DB::first(
            str_replace('SELECT COUNT(*)', "SELECT COUNT(*) AS n,
                SUM(c.status = 'pending') AS pending_n, COALESCE(SUM(CASE WHEN c.status = 'pending' THEN c.amount - c.reversed_amount END), 0) AS pending_amt,
                SUM(c.status = 'available') AS available_n, COALESCE(SUM(CASE WHEN c.status = 'available' THEN c.amount - c.reversed_amount END), 0) AS available_amt,
                SUM(c.status = 'paid') AS paid_n, COALESCE(SUM(CASE WHEN c.status = 'paid' THEN c.amount - c.reversed_amount END), 0) AS paid_amt,
                SUM(c.status = 'cancelled') AS cancelled_n, COALESCE(SUM(CASE WHEN c.status = 'cancelled' THEN c.amount END), 0) AS cancelled_amt,
                SUM(c.status = 'reversed') AS reversed_n,
                COALESCE(SUM(CASE WHEN c.status = 'reversed' THEN c.amount WHEN c.status IN ('pending', 'available', 'paid') THEN c.reversed_amount END), 0) AS reversed_amt", self::countSql())
                . " WHERE {$where}",
            $params,
        ) ?? [];
        $bucket = static fn (string $k) => ['count' => (int) ($row["{$k}_n"] ?? 0), 'amount' => round((float) ($row["{$k}_amt"] ?? 0), 2)];
        $pending = $bucket('pending');
        $available = $bucket('available');
        $paid = $bucket('paid');
        return [
            'total' => ['count' => $pending['count'] + $available['count'] + $paid['count'], 'amount' => round($pending['amount'] + $available['amount'] + $paid['amount'], 2)],
            'pending' => $pending, 'available' => $available, 'paid' => $paid,
            'cancelled' => $bucket('cancelled'), 'reversed' => $bucket('reversed'),
            'all' => (int) ($row['n'] ?? 0),
        ];
    }

    /**
     * Commission money for one affiliate (or all) earned in a UTC window — used by the
     * affiliate dashboard, performance pages and affiliate lists.
     * @return array<string, float|int>
     */
    public static function summary(?int $affiliateId, string $from, string $to): array
    {
        $where = "c.source_type = 'affiliate' AND c.earned_at BETWEEN ? AND ?" . ($affiliateId === null ? '' : ' AND c.affiliate_id = ?');
        $params = $affiliateId === null ? [$from, $to] : [$from, $to, $affiliateId];
        $b = self::buckets($where, $params);
        return [
            'earned' => $b['total']['amount'], 'count' => $b['total']['count'],
            'pending' => $b['pending']['amount'], 'available' => $b['available']['amount'], 'paid' => $b['paid']['amount'],
            'reversed' => $b['reversed']['amount'], 'cancelled' => $b['cancelled']['amount'],
        ];
    }

    /** GET /api/commissions/options — filter choices and what the current user may do. */
    public static function options(Request $request): array
    {
        return [
            'affiliates' => array_map(static fn ($a) => ['id' => AffiliateService::number((int) $a['id']), 'name' => $a['full_name'], 'code' => $a['partner_code']],
                DB::all("SELECT a.id, a.partner_code, u.full_name FROM affiliates a JOIN users u ON u.id = a.user_id
                          WHERE a.status <> 'rejected' OR EXISTS (SELECT 1 FROM commissions c WHERE c.affiliate_id = a.id) ORDER BY u.full_name")),
            'courses' => array_map(static fn ($c) => ['id' => (int) $c['id'], 'code' => $c['code'], 'title' => $c['title']],
                DB::all('SELECT id, code, title FROM courses ORDER BY title')),
            'statuses' => array_map(static fn ($s) => ['id' => $s, 'label' => self::LABELS[$s]], self::STATUSES),
            'validationDays' => self::validationDays(),
            'currency' => 'PKR',
            'can' => [
                'approve' => PermissionMiddleware::allows($request, 'commissions.edit'),
                'reverse' => PermissionMiddleware::allows($request, 'commissions.reverse'),
                'rules' => PermissionMiddleware::allows($request, 'commission_rules.view'),
            ],
        ];
    }

    /** GET /api/commissions/{id} (staff) or GET /api/affiliates/me/commissions/{id} (own). */
    public static function show(Request $request, string $public, ?array $own = null): array
    {
        self::releaseDue($request);
        $id = self::idFrom($public);
        $c = $id ? DB::first(self::COLUMNS . " WHERE c.id = ? AND c.source_type = 'affiliate'", [$id]) : null;
        // Another affiliate's commission is reported exactly like a missing one.
        if (!$c || ($own !== null && (int) $c['affiliate_id'] !== (int) $own['id'])
            || ($own === null && ($request->user['role_slug'] ?? '') === 'sales_agent' && (int) $c['beneficiary_user_id'] !== $request->userId())) {
            throw HttpException::notFound('Commission not found.');
        }
        $forAffiliate = $own !== null;
        $item = DB::first('SELECT list_price, unit_price, quantity, discount, tax, total FROM order_items WHERE id = ?', [(int) $c['order_item_id']]) ?? [];
        $adjustments = DB::all(
            'SELECT j.*, u.full_name AS by_name FROM commission_adjustments j LEFT JOIN users u ON u.id = j.created_by WHERE j.commission_id = ? ORDER BY j.id',
            [(int) $c['id']],
        );
        $now = gmdate('Y-m-d H:i:s');
        $earned = (string) $c['earned_at'];
        $ends = (string) $c['validation_ends_at'];
        $days = (int) $c['validation_days'];
        $elapsed = max(0, min($days, (int) floor((min(strtotime($now . ' UTC'), strtotime($ends . ' UTC')) - strtotime($earned . ' UTC')) / 86400)));
        $voided = in_array($c['status'], ['cancelled', 'reversed'], true);
        $validationState = $voided && ($c['cancelled_at'] ?? $c['reversed_at']) !== null && (string) ($c['cancelled_at'] ?? $c['reversed_at']) < $ends ? 'stopped'
            : ($c['status'] === 'pending' ? 'running' : 'complete');

        $out = [
            'commission' => self::present($c, $forAffiliate),
            'item' => [
                'id' => (int) $c['order_item_id'],
                'listPrice' => isset($item['list_price']) ? (float) $item['list_price'] : null,
                'unitPrice' => (float) ($item['unit_price'] ?? 0), 'quantity' => (int) ($item['quantity'] ?? 1),
                'discount' => (float) ($item['discount'] ?? 0), 'tax' => (float) ($item['tax'] ?? 0), 'total' => (float) ($item['total'] ?? 0),
            ],
            'order' => [
                'id' => $c['order_number'], 'status' => $c['order_status'], 'paymentStatus' => $c['payment_status'],
                'total' => (float) $c['order_total'], 'amountPaid' => (float) $c['order_paid'], 'amountRefunded' => (float) $c['order_refunded'],
                'placedAt' => AuthService::iso($c['placed_at']), 'paidAt' => AuthService::iso($c['order_confirmed_at']),
            ],
            'validation' => ['days' => $days, 'startsAt' => AuthService::iso($earned), 'endsAt' => AuthService::iso($ends), 'elapsedDays' => $elapsed, 'state' => $validationState],
            'adjustments' => array_map(static fn ($j) => [
                'type' => $j['type'], 'amount' => (float) $j['amount'], 'reversedTotal' => (float) $j['reversed_total'],
                'orderPaid' => (float) $j['order_paid'], 'orderRefunded' => (float) $j['order_refunded'], 'reason' => $j['reason'],
                'by' => $forAffiliate ? null : ($j['by_name'] ?? 'System'), 'at' => AuthService::iso($j['created_at']),
            ], $adjustments),
            'timeline' => self::timeline($c, $forAffiliate),
        ];
        if (!$forAffiliate) {
            $affiliate = DB::first('SELECT a.id, a.partner_type, a.commission_rate, u.full_name AS name, u.email FROM affiliates a JOIN users u ON u.id = a.user_id WHERE a.id = ?', [(int) $c['affiliate_id']]);
            $course = DB::first('SELECT c.id, c.title, c.category_id, c.commission_rate, c.price, c.sale_price, cat.name AS category FROM courses c LEFT JOIN course_categories cat ON cat.id = c.category_id WHERE c.id = ?', [(int) $c['course_id']]);
            $describe = static fn ($x) => ['id' => $x['ruleId'] ? CommissionRuleService::number($x['ruleId']) : null, 'source' => $x['source'],
                'sourceLabel' => CommissionRuleService::SOURCES[$x['source']], 'name' => $x['name'], 'summary' => CommissionRuleService::summary($x['rateType'], $x['rate']),
                'amount' => (float) CommissionRuleService::apply($x, Money::of($c['base_amount']), (int) ($item['quantity'] ?? 1))];
            $atEarning = $affiliate && $course ? CommissionRuleService::resolve($affiliate, $course, Dates::dayOf($earned)) : null;
            $today = $affiliate && $course ? CommissionRuleService::resolve($affiliate, $course, Dates::today()) : null;
            $ruleRow = $c['commission_rule_id'] ? DB::first("SELECT r.*, a.partner_code, au.full_name AS affiliate_name, co.code AS course_code, co.title AS course_title,
                    cat.name AS category_name, NULL AS created_by_name,
                    (SELECT COUNT(*) FROM commissions x WHERE x.commission_rule_id = r.id) AS usage_count,
                    (SELECT COALESCE(SUM(CASE WHEN x.status IN ('pending', 'available', 'paid') THEN x.amount - x.reversed_amount END), 0) FROM commissions x WHERE x.commission_rule_id = r.id) AS usage_amount
                  FROM commission_rules r LEFT JOIN affiliates a ON a.id = r.affiliate_id LEFT JOIN users au ON au.id = a.user_id
                  LEFT JOIN courses co ON co.id = r.course_id LEFT JOIN course_categories cat ON cat.id = r.category_id WHERE r.id = ?", [(int) $c['commission_rule_id']]) : null;
            $out += [
                'affiliateInfo' => ['email' => $affiliate['email'] ?? '', 'currentRate' => $affiliate && $affiliate['commission_rate'] !== null ? (float) $affiliate['commission_rate'] : null],
                'course' => ['category' => $course['category'] ?? null, 'currentPrice' => $course ? (float) CommissionRuleService::effectivePrice($course) : null],
                'rule' => $ruleRow ? CommissionRuleService::present($ruleRow) : null,
                'otherCandidates' => $atEarning ? array_values(array_map($describe, array_filter($atEarning['candidates'],
                    static fn ($x) => !($x['source'] === $c['rule_source'] && (int) ($x['ruleId'] ?? 0) === (int) ($c['commission_rule_id'] ?? 0))))) : [],
                'todayRule' => $today && $today['winner'] ? $describe($today['winner']) : null,
                'actions' => [
                    'approve' => $c['status'] === 'pending' && in_array($c['order_status'], self::PAID_ORDER, true) && PermissionMiddleware::allows($request, 'commissions.edit'),
                    'reverse' => in_array($c['status'], self::LIVE, true) && PermissionMiddleware::allows($request, 'commissions.reverse')
                        && ($c['status'] !== 'paid' || ($request->user['role_slug'] ?? '') === 'super_admin'),
                    'restore' => in_array($c['status'], ['cancelled', 'reversed'], true) && in_array($c['void_source'], ['manual', 'referral'], true)
                        && PermissionMiddleware::allows($request, 'commissions.reverse'),
                ],
                'reverseBlockedReason' => $c['status'] === 'paid' && ($request->user['role_slug'] ?? '') !== 'super_admin' ? 'Already paid out — only a Super Admin can reverse it.' : null,
            ];
        }
        return $out;
    }

    /** @return list<array<string, mixed>> oldest first */
    private static function timeline(array $c, bool $forAffiliate): array
    {
        $events = [
            ['kind' => 'order', 'at' => AuthService::iso($c['placed_at']), 'text' => "Order {$c['order_number']} placed" . ($forAffiliate ? '' : " by {$c['student_name']}"), 'actor' => $forAffiliate ? 'Learner' : (string) $c['student_name']],
        ];
        if ($c['order_confirmed_at']) {
            $events[] = ['kind' => 'payment', 'at' => AuthService::iso($c['order_confirmed_at']), 'text' => "Order {$c['order_number']} paid in full", 'actor' => 'Payments'];
        }
        foreach (DB::all("SELECT amount, created_at FROM payments WHERE order_id = ? AND type = 'refund' AND status = 'paid' ORDER BY id", [(int) $c['order_id']]) as $p) {
            $events[] = ['kind' => 'refund', 'at' => AuthService::iso($p['created_at']), 'text' => 'Refund of PKR ' . number_format((float) $p['amount'], 2) . " on {$c['order_number']}", 'actor' => 'Payments'];
        }
        $kinds = ['commissions.created' => 'created', 'commissions.available' => 'available', 'commissions.approved' => 'approved', 'commissions.adjusted' => 'refund',
            'commissions.reversed' => 'reversed', 'commissions.cancelled' => 'cancelled', 'commissions.restored' => 'restored', 'commissions.paid' => 'paid'];
        foreach (DB::all("SELECT l.action, l.description, l.created_at, l.user_id, u.full_name FROM user_activity_logs l LEFT JOIN users u ON u.id = l.user_id
                           WHERE l.target_type = 'commission' AND l.target_id = ? ORDER BY l.id", [(int) $c['id']]) as $l) {
            $events[] = [
                'kind' => $kinds[$l['action']] ?? 'admin',
                'at' => AuthService::iso($l['created_at']),
                'text' => $l['description'],
                'actor' => $l['user_id'] === null ? 'System' : ($forAffiliate ? 'TST' : ($l['full_name'] ?? 'Staff')),
            ];
        }
        if ($c['status'] === 'pending') {
            $events[] = ['kind' => 'validation', 'at' => AuthService::iso($c['validation_ends_at']), 'text' => 'Validation period ends — becomes available if the order isn\'t refunded', 'actor' => 'Scheduled', 'upcoming' => true];
        }
        usort($events, static fn ($a, $b) => strcmp((string) $a['at'], (string) $b['at']));
        return array_values(array_map(static fn ($e) => $e + ['upcoming' => false], $events));
    }

    public static function present(array $c, bool $forAffiliate = false): array
    {
        $amount = Money::of($c['amount']);
        $reversed = Money::of($c['reversed_amount']);
        $payable = in_array($c['status'], self::LIVE, true) ? Money::sub($amount, $reversed) : '0.00';
        return [
            'id' => self::number((int) $c['id']),
            'status' => $c['status'],
            'statusLabel' => self::LABELS[$c['status']] ?? $c['status'],
            'reason' => $c['status_reason'],
            'voidSource' => $c['void_source'],
            'affiliate' => ['id' => AffiliateService::number((int) $c['affiliate_id']), 'name' => $c['affiliate_name'], 'code' => $c['partner_code'], 'status' => $c['affiliate_status']],
            'referral' => $c['referral_id'] ? ['id' => ReferralService::number((int) $c['referral_id']), 'status' => $c['referral_status'],
                'attributedAt' => AuthService::iso($c['attributed_at'] ?? $c['referral_registered_at'] ?? null), 'link' => $c['link_code'] ? ['code' => $c['link_code'], 'name' => $c['link_name']] : null] : null,
            'customer' => $c['student_id'] ? array_filter(['id' => $c['student_code'], 'name' => $c['student_name'], 'email' => $forAffiliate ? null : $c['student_email']], static fn ($v) => $v !== null) : null,
            'order' => ['id' => $c['order_number'], 'status' => $c['order_status'], 'paymentStatus' => $c['payment_status']],
            'course' => $c['course_id'] ? ['id' => (int) $c['course_id'], 'code' => $c['course_code'], 'title' => $c['course_title']] : null,
            'basis' => (float) Money::of($c['base_amount']),
            'rateType' => $c['rate_type'],
            'rate' => (float) Money::of($c['rate']),
            'rateSummary' => CommissionRuleService::summary($c['rate_type'], $c['rate']),
            'ruleSource' => $c['rule_source'],
            'ruleSourceLabel' => CommissionRuleService::SOURCES[$c['rule_source']] ?? $c['rule_source'],
            'ruleId' => $forAffiliate || !$c['commission_rule_id'] ? null : CommissionRuleService::number((int) $c['commission_rule_id']),
            'ruleName' => $forAffiliate ? null : $c['rule_name'],
            'amount' => (float) $amount,
            'reversedAmount' => (float) $reversed,
            'payable' => (float) $payable,
            'currency' => $c['currency'],
            'earnedAt' => AuthService::iso($c['earned_at']),
            'validationDays' => (int) $c['validation_days'],
            'validationEndsAt' => AuthService::iso($c['validation_ends_at']),
            'availableAt' => AuthService::iso($c['available_at']),
            'approvedAt' => AuthService::iso($c['approved_at']),
            'paidAt' => AuthService::iso($c['paid_at']),
            'cancelledAt' => AuthService::iso($c['cancelled_at']),
            'reversedAt' => AuthService::iso($c['reversed_at']),
            'createdAt' => AuthService::iso($c['created_at']),
        ];
    }

    private static function countSql(): string
    {
        return 'SELECT COUNT(*) FROM commissions c JOIN orders o ON o.id = c.order_id JOIN affiliates a ON a.id = c.affiliate_id JOIN users au ON au.id = a.user_id
                LEFT JOIN students s ON s.id = c.student_id LEFT JOIN courses co ON co.id = c.course_id';
    }

    /**
     * @param bool $statsOnly drop status/search filters (KPIs describe the whole scope)
     * @param bool $withDates apply date_from/date_to
     * @return array{0: list<string>, 1: list<mixed>}
     */
    private static function filters(Request $request, ?array $own, bool $statsOnly, bool $withDates = true): array
    {
        $where = ["c.source_type = 'affiliate'"];
        $params = [];
        if ($own !== null) {
            $where[] = 'c.affiliate_id = ?';
            $params[] = (int) $own['id'];
        } elseif (($request->user['role_slug'] ?? '') === 'sales_agent') {
            // commissions.view lets a sales agent see their own commissions — never affiliates'.
            $where[] = 'c.beneficiary_user_id = ?';
            $params[] = $request->userId();
        } elseif (($aff = trim((string) $request->query('affiliate', ''))) !== '') {
            $where[] = 'c.affiliate_id = ?';
            $params[] = AffiliateService::idFromPublic($aff) ?? 0;
        }
        if ($withDates) {
            $day = '/^\d{4}-\d{2}-\d{2}$/';
            if (preg_match($day, $from = (string) $request->query('date_from', ''))) {
                $where[] = 'c.earned_at >= ?';
                $params[] = Dates::dayBoundUtc($from);
            }
            if (preg_match($day, $to = (string) $request->query('date_to', ''))) {
                $where[] = 'c.earned_at <= ?';
                $params[] = Dates::dayBoundUtc($to, true);
            }
        }
        if ($statsOnly) {
            return [$where, $params];
        }
        $status = (string) $request->query('status', '');
        if (in_array($status, self::STATUSES, true)) {
            $where[] = 'c.status = ?';
            $params[] = $status;
        } elseif ($status === 'voided') {
            $where[] = "c.status IN ('cancelled', 'reversed')";
        }
        if ($own === null && ($student = trim((string) $request->query('student', ''))) !== '') {
            $where[] = 's.student_code = ?';
            $params[] = strtoupper($student);
        }
        if (($course = trim((string) $request->query('course', ''))) !== '') {
            $where[] = ctype_digit($course) ? 'c.course_id = ?' : 'co.code = ?';
            $params[] = ctype_digit($course) ? (int) $course : $course;
        }
        if (($order = trim((string) $request->query('order', ''))) !== '') {
            $where[] = 'o.order_number = ?';
            $params[] = strtoupper($order);
        }
        $q = trim((string) $request->query('search', ''));
        if ($q !== '') {
            $like = '%' . addcslashes($q, '\\%_') . '%';
            $parts = ['o.order_number LIKE ?', 's.full_name LIKE ?', 's.student_code LIKE ?', 'co.title LIKE ?', 'co.code LIKE ?'];
            array_push($params, $like, $like, $like, $like, $like);
            if ($own === null) {
                $parts[] = 'au.full_name LIKE ?';
                $parts[] = 'a.partner_code LIKE ?';
                $parts[] = 'c.rule_name LIKE ?';
                array_push($params, $like, $like, $like);
            }
            if (($id = self::idFrom($q)) !== null) {
                $parts[] = 'c.id = ?';
                $params[] = $id;
            }
            $where[] = '(' . implode(' OR ', $parts) . ')';
        }
        return [$where, $params];
    }
}
