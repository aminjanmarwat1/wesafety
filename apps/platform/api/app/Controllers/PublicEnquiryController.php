<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\Enquiries\EnquiryIntakeService;
use App\Services\Enquiries\EnquirySettings;

/** POST /api/public/enquiries — the public website's enquiry intake (Stage 1.3.8). No sign-in. */
final class PublicEnquiryController
{
    /**
     * GET /api/public/enquiries/config (Stage 1.3.10): whether the website forms may send enquiries online, and the
     * public values they need (Turnstile site key, widget action, privacy-notice version). No sign-in; no stored data.
     */
    public function config(Request $request): void
    {
        ApiResponse::success(EnquirySettings::publicConfig(), 'Enquiry form settings retrieved.');
    }

    public function store(Request $request): void
    {
        EnquiryIntakeService::submit($request);
        // The same answer for a new enquiry, a duplicate and a honeypot hit: nothing about stored data is revealed.
        ApiResponse::success(null, EnquiryIntakeService::RECEIVED, 202);
    }
}
