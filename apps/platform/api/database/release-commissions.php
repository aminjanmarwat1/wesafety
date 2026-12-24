<?php

declare(strict_types=1);

/*
 * Makes commissions whose validation period has ended `available` and credits them to the
 * partner's wallet (CommissionService::releaseDue — the same step page loads already run, so
 * balances are on time even when nobody signs in). Idempotent: a commission is released once.
 * Schedule hourly:
 *
 *   php api/database/release-commissions.php
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require dirname(__DIR__) . '/bootstrap.php';

use App\Core\Database as DB;
use App\Core\Request;
use App\Services\CommissionService;

// Pending commissions whose validation period is over (what releaseDue looks at).
$due = static fn (): int => (int) DB::value(
    "SELECT COUNT(*) FROM commissions c JOIN orders o ON o.id = c.order_id
      WHERE c.status = 'pending' AND c.validation_ends_at <= ? AND o.status IN ('confirmed', 'completed') AND c.amount > c.reversed_amount",
    [DB::now()],
);
try {
    $before = $due();
    CommissionService::releaseDue(Request::capture(), true);
    $after = $due();
} catch (Throwable $e) {
    fwrite(STDERR, 'Failed: ' . $e->getMessage() . "\n");
    exit(2);
}
echo 'Released ' . max(0, $before - $after) . " commission(s).\n";
exit(0);
