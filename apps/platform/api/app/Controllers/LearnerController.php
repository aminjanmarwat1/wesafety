<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\LearnerPortalService;
use App\Services\LearnerProfileService;

/**
 * The learner portal: the signed-in learner's own courses, progress, enrollments, orders,
 * certificates, activity and profile. The learner always comes from the session
 * (LearnerPortalService::student) — staff, affiliates and agents get a 403.
 */
final class LearnerController
{
    public function dashboard(Request $request): void
    {
        ApiResponse::success(LearnerPortalService::dashboard($request), 'Dashboard retrieved successfully.');
    }

    public function courses(Request $request): void
    {
        ApiResponse::success(LearnerPortalService::courses($request), 'Courses retrieved successfully.');
    }

    public function course(Request $request): void
    {
        ApiResponse::success(LearnerPortalService::player($request, $request->params['code']), 'Course retrieved successfully.');
    }

    public function launch(Request $request): void
    {
        ApiResponse::success(LearnerPortalService::launch($request, $request->params['code']), 'Course link retrieved successfully.');
    }

    public function enrollments(Request $request): void
    {
        ApiResponse::success(LearnerPortalService::enrollments($request), 'Enrollments retrieved successfully.');
    }

    public function orders(Request $request): void
    {
        ApiResponse::success(LearnerPortalService::orders($request), 'Orders retrieved successfully.');
    }

    public function certificates(Request $request): void
    {
        ApiResponse::success(LearnerPortalService::certificates($request), 'Certificates retrieved successfully.');
    }

    public function activity(Request $request): void
    {
        ApiResponse::success(LearnerPortalService::activity($request), 'Activity retrieved successfully.');
    }

    public function referral(Request $request): void
    {
        ApiResponse::success(LearnerPortalService::referral($request), 'Referral retrieved successfully.');
    }

    public function profile(Request $request): void
    {
        ApiResponse::success(LearnerProfileService::show($request), 'Profile retrieved successfully.');
    }

    public function updateProfile(Request $request): void
    {
        ApiResponse::success(LearnerProfileService::update($request), 'Profile updated.');
    }

    public function photo(Request $request): void
    {
        ApiResponse::success(LearnerProfileService::photo($request), 'Photo updated.');
    }
}
