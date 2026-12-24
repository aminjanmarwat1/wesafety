<?php

declare(strict_types=1);

/*
 * Moodle health check (Stage L1): re-tests every switched-on Moodle capability with one read-only call
 * (core_webservice_get_site_info) and switches off any capability whose test no longer passes. Does nothing while
 * LMS_INTEGRATION_ALLOWED is off or no capability is on. Schedule every 15 minutes:
 *
 *   php api/database/lms-health.php
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require dirname(__DIR__) . '/bootstrap.php';

use App\Services\MoodleIntegrationService;

try {
    $r = MoodleIntegrationService::healthCheck();
} catch (Throwable $e) {
    fwrite(STDERR, 'Failed: ' . $e->getMessage() . "\n");
    exit(2);
}
if (!$r['ran']) {
    echo $r['reason'] . " Nothing checked.\n";
    exit(0);
}
$failed = 0;
foreach ($r['results'] as $key => $res) {
    echo "{$key}: " . ($res['ok'] ? 'ok' : 'FAILED') . " — {$res['message']}\n";
    $failed += $res['ok'] ? 0 : 1;
}
exit($failed > 0 ? 1 : 0);
