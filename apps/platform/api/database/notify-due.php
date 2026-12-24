<?php

declare(strict_types=1);

/*
 * Sends "Follow-up due" notifications to sales agents for follow-ups due within the next hour.
 * Each follow-up notifies its agent once (idempotent), so it is safe to run as often as you like.
 * Schedule every 15 minutes:
 *
 *   php api/database/notify-due.php
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require dirname(__DIR__) . '/bootstrap.php';

use App\Services\NotificationService;

try {
    $sent = NotificationService::followUpsDue();
} catch (Throwable $e) {
    fwrite(STDERR, 'Failed: ' . $e->getMessage() . "\n");
    exit(2);
}
echo "Sent {$sent} follow-up reminder(s).\n";
exit(0);
