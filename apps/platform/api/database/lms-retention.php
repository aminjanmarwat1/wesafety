<?php

declare(strict_types=1);

/*
 * LMS log retention (Stage L1): deletes LMS sync-log rows older than 365 days, Moodle health checks older than 90 days,
 * and finished LMS operations (succeeded / failed) older than 365 days. Unfinished operations are kept until someone
 * has looked at them. Stage L6: Moodle progress rows and syncs past the Super Admin's retention period. Schedule daily:
 *
 *   php api/database/lms-retention.php
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require dirname(__DIR__) . '/bootstrap.php';

use App\Services\MoodleIntegrationService;
use App\Services\MoodleProgressService;
use App\Services\MoodleReportingService;

try {
    $r = MoodleIntegrationService::purgeOld();
    // Stage L3: Moodle reporting syncs older than 365 days, except the newest successful snapshot.
    $reportSyncs = MoodleReportingService::purgeOld();
    // Stage L6: Moodle progress rows not checked within the retention period set by the Super Admin (default 365
    // days), and progress syncs older than that except the newest successful one.
    $progress = MoodleProgressService::purgeOld();
} catch (Throwable $e) {
    fwrite(STDERR, 'Failed: ' . $e->getMessage() . "\n");
    exit(2);
}
echo "Deleted {$r['syncLog']} sync-log rows, {$r['healthChecks']} health checks, {$r['operations']} finished operations, {$reportSyncs} Moodle reporting syncs, {$progress['progress']} Moodle progress rows, {$progress['syncs']} Moodle progress syncs.\n";
exit(0);
