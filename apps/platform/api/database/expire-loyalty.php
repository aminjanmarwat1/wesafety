<?php

declare(strict_types=1);

/*
 * Expires loyalty balances with no activity for LOYALTY_EXPIRY_MONTHS (default 24). Each
 * expiry is an `expired` ledger row; running it again expires nothing twice. Schedule daily:
 *
 *   php api/database/expire-loyalty.php
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require dirname(__DIR__) . '/bootstrap.php';

use App\Services\LoyaltyService;

try {
    $r = LoyaltyService::expireInactive();
} catch (Throwable $e) {
    fwrite(STDERR, 'Failed: ' . $e->getMessage() . "\n");
    exit(2);
}
echo "Expired {$r['points']} points on {$r['accounts']} account(s).\n";
exit(0);
