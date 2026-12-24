<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\HttpException;
use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\LmsIntegrationService;
use App\Services\SalesService;

/**
 * The external LMS integration (/api/lms/*). Connection settings and the connection test are
 * Super Admin only; course mapping, sync and enrollment retries follow the Courses / Enrollments
 * permissions. The LMS API key never leaves the server.
 *
 * Stage 1.3.14 (finding S1 of Stage 1.3.13): the LMS hand-off list and the sync log are guarded by
 * `enrollments.view`, which Sales Agents hold for their own scoped enrollment pages. These two views
 * are not scoped to an agent's customers, so Sales Agents are refused them here; staff are unchanged.
 */
final class LmsController
{
    public function settings(Request $request): void
    {
        ApiResponse::success(LmsIntegrationService::publicSettings(), 'LMS settings retrieved successfully.');
    }

    public function saveSettings(Request $request): void
    {
        ApiResponse::success(LmsIntegrationService::saveSettings($request), 'LMS settings saved.');
    }

    public function testConnection(Request $request): void
    {
        $r = LmsIntegrationService::testConnection($request);
        ApiResponse::success($r, $r['ok'] ? 'Connected to the LMS.' : 'The LMS connection failed.');
    }

    public function overview(Request $request): void
    {
        ApiResponse::success(LmsIntegrationService::overview($request), 'LMS overview retrieved successfully.');
    }

    public function courses(Request $request): void
    {
        ApiResponse::success(LmsIntegrationService::lmsCourses($request), 'LMS courses retrieved successfully.');
    }

    public function mappings(Request $request): void
    {
        ApiResponse::success(LmsIntegrationService::mappings(), 'Course mappings retrieved successfully.');
    }

    public function map(Request $request): void
    {
        ApiResponse::success(LmsIntegrationService::map($request, $request->params['course']), 'Course mapped to the LMS.');
    }

    public function unmap(Request $request): void
    {
        ApiResponse::success(LmsIntegrationService::unmap($request, $request->params['course']), 'LMS mapping removed.');
    }

    public function syncCourses(Request $request): void
    {
        ApiResponse::success(LmsIntegrationService::syncCourses($request), 'Course mappings synced with the LMS.');
    }

    public function enrollments(Request $request): void
    {
        self::denySalesAgent($request);
        ApiResponse::success(LmsIntegrationService::enrollments($request), 'LMS enrollments retrieved successfully.');
    }

    public function syncEnrollments(Request $request): void
    {
        ApiResponse::success(LmsIntegrationService::syncPending($request), 'Enrollments synced with the LMS.');
    }

    public function retry(Request $request): void
    {
        ApiResponse::success(LmsIntegrationService::retry($request, $request->params['id']), 'LMS sync retried.');
    }

    public function log(Request $request): void
    {
        self::denySalesAgent($request);
        ApiResponse::success(LmsIntegrationService::syncLog($request), 'LMS sync log retrieved successfully.');
    }

    /** The LMS hand-off list and sync log cover every learner: not for Sales Agents (Stage 1.3.14, S1). */
    private static function denySalesAgent(Request $request): void
    {
        if (SalesService::isAgent($request)) {
            throw HttpException::forbidden('The LMS hand-off views are for staff only.');
        }
    }
}
