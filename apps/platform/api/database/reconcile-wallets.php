<?php

declare(strict_types=1);

/*
 * Proves every affiliate wallet from its ledger (read-only — nothing is changed).
 *
 *   php api/database/reconcile-wallets.php          report; mismatches are also activity-logged
 *   php api/database/reconcile-wallets.php --quiet  exit code only (0 = all wallets reconcile)
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require dirname(__DIR__) . '/bootstrap.php';

use App\Services\WalletReconciliationService;

$quiet = in_array('--quiet', array_slice($argv, 1), true);
try {
    $report = WalletReconciliationService::run();
} catch (Throwable $e) {
    fwrite(STDERR, 'Failed: ' . $e->getMessage() . "\n");
    exit(2);
}
if (!$quiet) {
    echo "Wallets checked: {$report['wallets']} · reconciled: {$report['ok']} · mismatched: {$report['mismatched']}\n";
    foreach ($report['results'] as $r) {
        echo "  {$r['wallet']}\n";
        foreach ($r['issues'] as $issue) {
            echo "    - {$issue}\n";
        }
    }
}
exit($report['mismatched'] > 0 ? 1 : 0);
