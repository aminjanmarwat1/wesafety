<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\AnalyticsService;
use App\Services\DashboardService;

/** Read-only analytics and dashboard widgets. */
final class AnalyticsController
{
    public function index(Request $request): void
    {
        ApiResponse::success(AnalyticsService::analytics($request), 'Analytics retrieved successfully.');
    }

    public function options(Request $request): void
    {
        ApiResponse::success(AnalyticsService::options($request), 'Analytics options retrieved successfully.');
    }

    public function timeseries(Request $request): void
    {
        ApiResponse::success(AnalyticsService::timeseries($request), 'Time series retrieved successfully.');
    }

    public function dashboard(Request $request): void
    {
        ApiResponse::success(DashboardService::admin($request), 'Dashboard retrieved successfully.');
    }

    public function overview(Request $request): void
    {
        ApiResponse::success(DashboardService::overview($request), 'Dashboard overview retrieved successfully.');
    }
}
