<?php

declare(strict_types=1);

/*
 * Proves every loyalty account from its ledger (read-only — nothing is changed).
 *
 *   php api/database/reconcile-loyalty.php          report; mismatches are also activity-logged
 *   php api/database/reconcile-loyalty.php --quiet  exit code only (0 = all accounts reconcile)
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require dirname(__DIR__) . '/bootstrap.php';

use App\Services\LoyaltyReconciliationService;

$quiet = in_array('--quiet', array_slice($argv, 1), true);
try {
    $report = LoyaltyReconciliationService::run();
} catch (Throwable $e) {
    fwrite(STDERR, 'Failed: ' . $e->getMessage() . "\n");
    exit(2);
}
if (!$quiet) {
    echo "Loyalty accounts checked: {$report['accounts']} · reconciled: {$report['ok']} · mismatched: {$report['mismatched']}\n";
    foreach ($report['results'] as $r) {
        echo "  account #{$r['account']}\n";
        foreach ($r['issues'] as $issue) {
            echo "    - {$issue}\n";
        }
    }
}
exit($report['mismatched'] > 0 ? 1 : 0);
