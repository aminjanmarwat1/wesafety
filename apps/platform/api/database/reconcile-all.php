<?php

declare(strict_types=1);

/*
 * Full financial reconciliation (read-only — nothing is changed or logged): orders ↔ items,
 * payments, refunds and payment status; commissions ↔ orders, beneficiaries and amounts;
 * payouts ↔ payout transactions and reserved balances; sales orders ↔ agent commissions;
 * every wallet and loyalty account proved from its ledger. Same checks as Reports →
 * Reconciliation.
 *
 *   php api/database/reconcile-all.php          report
 *   php api/database/reconcile-all.php --quiet  exit code only (0 = everything reconciles)
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require dirname(__DIR__) . '/bootstrap.php';

use App\Core\Request;
use App\Services\ReconciliationReportService;

$quiet = in_array('--quiet', array_slice($argv, 1), true);
try {
    $report = ReconciliationReportService::run(Request::capture());
} catch (Throwable $e) {
    fwrite(STDERR, 'Failed: ' . $e->getMessage() . "\n");
    exit(2);
}
if (!$quiet) {
    $t = $report['totals'];
    echo "Reconciliation at {$report['checkedAt']}: " . ($report['ok'] ? 'all checks pass' : "{$report['failed']} check(s) FAILED") . "\n";
    echo "  payments ledger: paid {$t['ledgerPaid']}, refunded {$t['ledgerRefunded']}, net {$t['netRevenue']}"
        . " | orders: paid {$t['ordersPaid']}, refunded {$t['ordersRefunded']}\n";
    foreach ($report['checks'] as $c) {
        $n = (int) ($c['issues'] ?? 0);
        echo '  [' . ($c['ok'] ? ' ok ' : 'FAIL') . "] {$c['title']}" . ($n ? " — {$n} issue(s)" : '') . "\n";
        foreach ($c['examples'] as $x) {
            echo "         {$x['ref']}: expected " . var_export($x['expected'], true) . ', actual ' . var_export($x['actual'], true) . "\n";
        }
    }
}
$totalsAgree = abs($report['totals']['ledgerPaid'] - $report['totals']['ordersPaid']) < 0.01
    && abs($report['totals']['ledgerRefunded'] - $report['totals']['ordersRefunded']) < 0.01;
if (!$totalsAgree && !$quiet) {
    echo "  [FAIL] Payment ledger totals differ from the order totals.\n";
}
exit($report['ok'] && $totalsAgree ? 0 : 1);
