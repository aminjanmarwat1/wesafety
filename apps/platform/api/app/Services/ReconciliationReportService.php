<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Database as DB;
use App\Core\Request;

/**
 * GET /api/reports/reconciliation — read-only consistency checks across the financial modules.
 * Nothing is corrected or logged here; each check lists up to 20 example records.
 */
final class ReconciliationReportService
{
    public static function run(Request $request): array
    {
        $checks = [
            self::check('orders_items', 'Order totals match their items', 'Orders whose total differs from the sum of their line totals',
                'SELECT o.order_number AS ref, o.total AS expected, COALESCE(t.s, 0) AS actual FROM orders o
                   LEFT JOIN (SELECT order_id, SUM(total) AS s FROM order_items GROUP BY order_id) t ON t.order_id = o.id
                  WHERE ABS(o.total - COALESCE(t.s, 0)) > 0.009'),
            self::check('orders_paid', 'Amount paid matches the payments', 'Orders whose amount_paid differs from their successful payments',
                "SELECT o.order_number AS ref, o.amount_paid AS expected, COALESCE(t.s, 0) AS actual FROM orders o
                   LEFT JOIN (SELECT order_id, SUM(amount) AS s FROM payments WHERE type = 'payment' AND status IN ('paid', 'partially_refunded', 'refunded') GROUP BY order_id) t ON t.order_id = o.id
                  WHERE ABS(o.amount_paid - COALESCE(t.s, 0)) > 0.009"),
            self::check('orders_refunded', 'Amount refunded matches the refunds', 'Orders whose amount_refunded differs from their refund payments',
                "SELECT o.order_number AS ref, o.amount_refunded AS expected, COALESCE(t.s, 0) AS actual FROM orders o
                   LEFT JOIN (SELECT order_id, SUM(amount) AS s FROM payments WHERE type = 'refund' AND status = 'paid' GROUP BY order_id) t ON t.order_id = o.id
                  WHERE ABS(o.amount_refunded - COALESCE(t.s, 0)) > 0.009"),
            self::check('payments_refunds', 'Refunds match the payments they came from', 'Payments whose refunded_amount differs from their refund rows, or refunds over the amount paid',
                "SELECT p.transaction_ref AS ref, p.refunded_amount AS expected, COALESCE(t.s, 0) AS actual FROM payments p
                   LEFT JOIN (SELECT parent_id, SUM(amount) AS s FROM payments WHERE type = 'refund' AND status = 'paid' GROUP BY parent_id) t ON t.parent_id = p.id
                  WHERE p.type = 'payment' AND (ABS(p.refunded_amount - COALESCE(t.s, 0)) > 0.009 OR p.refunded_amount > p.amount + 0.009)"),
            // Same rule as OrderService::recalculate.
            self::check('orders_payment_status', 'Payment status matches the payments', 'Orders whose payment_status differs from what their payments and refunds give',
                "SELECT x.order_number AS ref, x.computed AS expected, x.payment_status AS actual FROM (
                   SELECT o.order_number, o.payment_status,
                          CASE WHEN COALESCE(r.s, 0) > 0 AND COALESCE(r.s, 0) >= COALESCE(p.s, 0) - 0.004 THEN 'refunded'
                               WHEN COALESCE(r.s, 0) > 0 THEN 'partially_refunded'
                               WHEN COALESCE(p.s, 0) <= 0 THEN IF(o.total <= 0, 'paid', 'unpaid')
                               WHEN COALESCE(p.s, 0) >= o.total - 0.004 THEN 'paid'
                               ELSE 'partially_paid' END AS computed
                     FROM orders o
                     LEFT JOIN (SELECT order_id, SUM(amount) AS s FROM payments WHERE type = 'payment' AND status IN ('paid', 'partially_refunded', 'refunded') GROUP BY order_id) p ON p.order_id = o.id
                     LEFT JOIN (SELECT order_id, SUM(amount) AS s FROM payments WHERE type = 'refund' AND status = 'paid' GROUP BY order_id) r ON r.order_id = o.id
                 ) x WHERE x.computed <> x.payment_status"),
            self::check('commissions_beneficiary', 'Commissions belong to the right partner', "Commissions whose beneficiary isn't the affiliate's account or the order's sales agent, or whose item is on another order",
                "SELECT CONCAT('COM-', c.id) AS ref, COALESCE(a.user_id, so.sales_agent_id) AS expected, c.beneficiary_user_id AS actual FROM commissions c
                   LEFT JOIN affiliates a ON a.id = c.affiliate_id
                   LEFT JOIN sales_orders so ON so.order_id = c.order_id
                   LEFT JOIN order_items oi ON oi.id = c.order_item_id
                  WHERE (c.source_type = 'affiliate' AND (a.id IS NULL OR a.user_id <> c.beneficiary_user_id))
                     OR (c.source_type = 'sales_agent' AND (so.id IS NULL OR so.sales_agent_id <> c.beneficiary_user_id))
                     OR (c.order_item_id IS NOT NULL AND (oi.id IS NULL OR oi.order_id <> c.order_id))"),
            self::check('commissions_amounts', 'Commission amounts are consistent', 'Commissions with a reversal larger than the amount or a negative amount',
                'SELECT CONCAT(\'COM-\', c.id) AS ref, c.amount AS expected, c.reversed_amount AS actual FROM commissions c
                  WHERE c.reversed_amount > c.amount + 0.009 OR c.amount < 0'),
            self::check('commissions_orders', 'No live commission on a cancelled or refunded order', 'Pending / available / paid commissions whose order is cancelled or fully refunded with nothing left to pay',
                "SELECT CONCAT('COM-', c.id) AS ref, o.order_number AS expected, c.status AS actual FROM commissions c JOIN orders o ON o.id = c.order_id
                  WHERE c.status IN ('pending', 'available', 'paid') AND c.amount - c.reversed_amount > 0.009
                    AND (o.status = 'cancelled' OR (o.payment_status = 'refunded' AND o.amount_paid - o.amount_refunded <= 0.009))"),
            self::check('payouts_paid', 'Paid payouts have their payment record', "Payout requests marked paid without a 'paid' payout transaction of the same amount",
                "SELECT CONCAT('PAY-', pr.id) AS ref, pr.amount AS expected, COALESCE(pt.amount, 0) AS actual FROM payout_requests pr
                   LEFT JOIN payout_transactions pt ON pt.payout_request_id = pr.id AND pt.type = 'paid'
                  WHERE pr.status = 'paid' AND (pt.id IS NULL OR ABS(pt.amount - pr.amount) > 0.009)"),
            self::check('payouts_reserved', 'Reserved wallet balance matches open payouts', 'Wallets whose reserved balance differs from their open payout requests',
                "SELECT CONCAT('WAL-', w.id) AS ref, w.reserved_balance AS expected, COALESCE(t.s, 0) AS actual FROM wallets w
                   LEFT JOIN (SELECT wallet_id, SUM(amount) AS s FROM payout_requests WHERE status IN ('pending', 'under_review', 'approved', 'processing') GROUP BY wallet_id) t ON t.wallet_id = w.id
                  WHERE ABS(w.reserved_balance - COALESCE(t.s, 0)) > 0.009"),
            // (Staff may label an order's source "sales" without an agent; only agent orders must say "sales".)
            self::check('sales_orders', 'Agent orders carry the sales source', "sales_orders rows whose order's source isn't 'sales'",
                "SELECT o.order_number AS ref, 'sales' AS expected, o.source AS actual FROM sales_orders so JOIN orders o ON o.id = so.order_id WHERE o.source <> 'sales'"),
            self::check('sales_commissions', 'Paid sales orders have their agent commission', 'Paid agent orders (confirmed / completed) without a sales-agent commission row',
                "SELECT o.order_number AS ref, 'commission' AS expected, 'none' AS actual FROM sales_orders so JOIN orders o ON o.id = so.order_id
                  WHERE o.status IN ('confirmed', 'completed') AND NOT EXISTS (SELECT 1 FROM commissions c WHERE c.order_id = o.id AND c.source_type = 'sales_agent')"),
        ];

        // The modules' own ledger checks, run without logging (this endpoint changes nothing).
        $wallets = WalletReconciliationService::run($request, false);
        $checks[] = ['id' => 'wallets', 'title' => 'Wallet balances match their ledgers', 'description' => 'Wallet balances re-derived from wallet transactions and commissions',
            'ok' => $wallets['mismatched'] === 0, 'checked' => $wallets['wallets'], 'issues' => $wallets['mismatched'],
            'examples' => array_slice(array_map(static fn ($r) => ['ref' => $r['wallet'], 'expected' => null, 'actual' => implode('; ', $r['issues'])], $wallets['results']), 0, 20)];
        $loyalty = LoyaltyReconciliationService::run($request, false);
        $checks[] = ['id' => 'loyalty', 'title' => 'Loyalty balances match their ledgers', 'description' => 'Point balances re-derived from loyalty transactions',
            'ok' => ($loyalty['mismatched'] ?? 0) === 0, 'checked' => (int) ($loyalty['accounts'] ?? 0), 'issues' => (int) ($loyalty['mismatched'] ?? 0),
            'examples' => array_slice(array_map(static fn ($r) => ['ref' => 'Account #' . $r['account'], 'expected' => null, 'actual' => implode('; ', $r['issues'])], $loyalty['results'] ?? []), 0, 20)];

        // Revenue totals two ways: the payment ledger vs the order columns.
        $ledger = DB::first("SELECT COALESCE(SUM(CASE WHEN type = 'payment' AND status IN ('paid', 'partially_refunded', 'refunded') THEN amount END), 0) AS paid,
                                    COALESCE(SUM(CASE WHEN type = 'refund' AND status = 'paid' THEN amount END), 0) AS refunded FROM payments") ?? [];
        $orders = DB::first('SELECT COALESCE(SUM(amount_paid), 0) AS paid, COALESCE(SUM(amount_refunded), 0) AS refunded FROM orders') ?? [];
        $bad = array_values(array_filter($checks, static fn ($c) => !$c['ok']));
        return [
            'checkedAt' => gmdate('Y-m-d\TH:i:s\Z'),
            'ok' => !$bad,
            'failed' => count($bad),
            'totals' => [
                'ledgerPaid' => round((float) $ledger['paid'], 2), 'ledgerRefunded' => round((float) $ledger['refunded'], 2),
                'ordersPaid' => round((float) $orders['paid'], 2), 'ordersRefunded' => round((float) $orders['refunded'], 2),
                'netRevenue' => round((float) bcsub((string) $ledger['paid'], (string) $ledger['refunded'], 2), 2),
            ],
            'checks' => $checks,
        ];
    }

    private static function check(string $id, string $title, string $description, string $sql): array
    {
        $issues = (int) DB::value("SELECT COUNT(*) FROM ({$sql}) x");
        $examples = $issues ? array_map(static fn ($r) => ['ref' => (string) $r['ref'], 'expected' => $r['expected'], 'actual' => $r['actual']], DB::all("{$sql} LIMIT 20")) : [];
        return ['id' => $id, 'title' => $title, 'description' => $description, 'ok' => $issues === 0, 'issues' => $issues, 'examples' => $examples];
    }
}
