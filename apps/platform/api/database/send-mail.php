<?php

declare(strict_types=1);

/*
 * Sends queued emails (mail_outbox): notification copies, invitations, welcome and password-reset
 * emails. Atomic claims exclude concurrent sends; stale/ambiguous claims require relay-log review.
 * temporary failures are retried with backoff (bounded), permanent ones are recorded and stopped.
 * Payload retention still runs while delivery is off. Schedule every minute:
 *
 *   php api/database/send-mail.php
 *
 * Exit codes: 0 ok (or email off), 1 failed or ambiguous deliveries, 2 error.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require dirname(__DIR__) . '/bootstrap.php';

use App\Services\Mail\MailOutbox;
use App\Services\PlatformSettingsService;

try {
    // The platform name and support contacts in the emails come from Settings.
    PlatformSettingsService::apply();
    $r = MailOutbox::dispatch();
} catch (Throwable $e) {
    fwrite(STDERR, "Mail worker failed; check database availability and configuration. No SMTP details are logged.\n");
    exit(2);
}
if ($r['disabled']) {
    echo "Email delivery is off — nothing sent. Ambiguous deliveries: {$r['unknown']}.\n";
    exit($r['unknown'] > 0 ? 1 : 0);
}
echo "Sent {$r['sent']}, retrying {$r['retrying']}, failed {$r['failed']}, skipped {$r['skipped']}, quiet-hour deferred {$r['deferred']}, ambiguous {$r['unknown']}.\n";
exit($r['failed'] > 0 || $r['unknown'] > 0 ? 1 : 0);
