<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\Mail\MailOutbox;
use App\Services\Mail\MailSettingsService;

/**
 * Super Admin → Settings → Mail. Every route is auth:super_admin (and CSRF for changes); nothing
 * here ever returns the SMTP password or an encryption key.
 */
final class MailController
{
    /** GET /api/settings/mail */
    public function show(Request $request): void
    {
        ApiResponse::success(MailSettingsService::view());
    }

    /** PUT /api/settings/mail */
    public function save(Request $request): void
    {
        ApiResponse::success(MailSettingsService::save($request), 'Mail settings saved.');
    }

    /** POST /api/settings/mail/test-connection */
    public function testConnection(Request $request): void
    {
        $r = MailSettingsService::testConnection($request);
        ApiResponse::success($r, (string) $r['message']);
    }

    /** POST /api/settings/mail/test-email {to} */
    public function testEmail(Request $request): void
    {
        $r = MailSettingsService::sendTest($request);
        ApiResponse::success($r, (string) $r['message']);
    }

    /** GET /api/settings/mail/deliveries?status=&page= */
    public function deliveries(Request $request): void
    {
        ApiResponse::success(MailOutbox::list($request));
    }

    /** POST /api/settings/mail/deliveries/{id}/retry */
    public function retry(Request $request): void
    {
        ApiResponse::success(MailOutbox::retry($request, (string) $request->params['id']), 'Queued again.');
    }
}
