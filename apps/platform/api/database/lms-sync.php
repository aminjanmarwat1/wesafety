<?php

declare(strict_types=1);

/*
 * Retries the LMS sync for active enrollments that aren't in the LMS yet (failed, pending or
 * not mapped) — the same as "Sync all active enrollments" in Admin → LMS. Up to 200 per run;
 * an enrollment already in the LMS is never sent twice. Does nothing while the LMS
 * integration is switched off. Schedule hourly:
 *
 *   php api/database/lms-sync.php
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require dirname(__DIR__) . '/bootstrap.php';

use App\Core\HttpException;
use App\Core\Request;
use App\Services\LmsIntegrationService;

try {
    $r = LmsIntegrationService::syncPending(Request::capture());
} catch (HttpException $e) {
    if ($e->errorCode === 'lms_disabled') {
        echo "LMS integration is off — nothing to sync.\n";
        exit(0);
    }
    fwrite(STDERR, 'Failed: ' . $e->getMessage() . "\n");
    exit(2);
} catch (Throwable $e) {
    fwrite(STDERR, 'Failed: ' . $e->getMessage() . "\n");
    exit(2);
}
echo "Checked {$r['checked']}: {$r['enrolled']} enrolled, {$r['not_mapped']} not mapped, {$r['failed']} failed.\n";
// Failures are recorded in the LMS sync log; a non-zero exit lets the scheduler flag them.
exit($r['failed'] > 0 ? 1 : 0);
