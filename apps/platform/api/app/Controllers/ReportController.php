<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\ReconciliationReportService;
use App\Services\ReportExportService;
use App\Services\ReportService;

/** Reports are read-only: staff by permission, sales agents / affiliates their own records only. */
final class ReportController
{
    public function options(Request $request): void
    {
        ApiResponse::success(ReportService::options($request), 'Report options retrieved successfully.');
    }

    public function overview(Request $request): void
    {
        ApiResponse::success(ReportService::overview($request), 'Reports overview retrieved successfully.');
    }

    public function exports(Request $request): void
    {
        ApiResponse::success(ReportExportService::recent($request), 'Recent exports retrieved successfully.');
    }

    public function reconciliation(Request $request): void
    {
        ApiResponse::success(ReconciliationReportService::run($request), 'Reconciliation completed.');
    }

    public function show(Request $request): void
    {
        ApiResponse::success(ReportService::report($request, $request->params['type']), 'Report retrieved successfully.');
    }

    public function table(Request $request): void
    {
        ApiResponse::success(ReportService::table($request, $request->params['type'], $request->params['table']), 'Report table retrieved successfully.');
    }

    public function export(Request $request): void
    {
        $file = ReportExportService::report($request, $request->params['type']);
        ApiResponse::file($file['body'], $file['filename'], $file['mime']);
    }

    public function exportTable(Request $request): void
    {
        $file = ReportExportService::table($request, $request->params['type'], $request->params['table']);
        ApiResponse::file($file['body'], $file['filename'], $file['mime']);
    }
}
