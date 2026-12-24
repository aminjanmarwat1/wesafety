<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\Enquiries\EnquiryService;
use App\Services\Enquiries\WebsiteCourses;

/** Super Admin handling of website enquiries (/api/enquiries*, Stage 1.3.8). */
final class EnquiryController
{
    public function index(Request $request): void
    {
        ApiResponse::success(EnquiryService::list($request), 'Enquiries retrieved successfully.');
    }

    /** Stage 1.3.9: the sales agents an enquiry can be assigned to. */
    public function agents(Request $request): void
    {
        ApiResponse::success(EnquiryService::agents($request), 'Sales agents retrieved successfully.');
    }

    /** Stage 1.3.12: website courses, their platform course links and enquiry counts. */
    public function courses(Request $request): void
    {
        ApiResponse::success(WebsiteCourses::mappingIndex($request), 'Website courses retrieved successfully.');
    }

    /** Stage 1.3.12: link a website course to an existing platform course, or unlink it. */
    public function mapCourse(Request $request): void
    {
        ApiResponse::success(WebsiteCourses::updateMapping($request), 'Course link saved.');
    }

    public function show(Request $request): void
    {
        ApiResponse::success(EnquiryService::show($request, $request->params['id']), 'Enquiry retrieved successfully.');
    }

    public function assign(Request $request): void
    {
        ApiResponse::success(EnquiryService::assign($request, $request->params['id']), 'Enquiry assigned successfully.');
    }

    public function status(Request $request): void
    {
        ApiResponse::success(EnquiryService::setStatus($request, $request->params['id']), 'Enquiry updated successfully.');
    }
}
