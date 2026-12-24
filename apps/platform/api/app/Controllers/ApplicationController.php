<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\ApplicationAccessService;

/** Application access management (Stage 1.3.3) — Super Admin only (routes use `auth:super_admin`). */
final class ApplicationController
{
    /** GET /api/applications */
    public function index(Request $request): void
    {
        ApiResponse::success(ApplicationAccessService::catalogue());
    }

    /** GET /api/applications/users?q= */
    public function users(Request $request): void
    {
        ApiResponse::success(ApplicationAccessService::users($request));
    }

    /** GET /api/users/{id}/applications */
    public function show(Request $request): void
    {
        ApiResponse::success(ApplicationAccessService::show($request->params['id']));
    }

    /** PUT /api/users/{id}/applications/{app} {access, confirm?} */
    public function update(Request $request): void
    {
        ApiResponse::success(
            ApplicationAccessService::update($request, $request->params['id'], $request->params['app']),
            'Application access updated.',
        );
    }
}
