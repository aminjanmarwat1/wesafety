<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\AffiliateService;
use App\Services\CommissionService;

final class CommissionController
{
    public function index(Request $request): void
    {
        ApiResponse::success(CommissionService::list($request), 'Commissions retrieved successfully.');
    }

    public function stats(Request $request): void
    {
        CommissionService::releaseDue($request);
        ApiResponse::success(CommissionService::stats($request, null), 'Commission summary retrieved successfully.');
    }

    public function options(Request $request): void
    {
        ApiResponse::success(CommissionService::options($request), 'Commission options retrieved successfully.');
    }

    public function show(Request $request): void
    {
        ApiResponse::success(CommissionService::show($request, $request->params['id']), 'Commission retrieved successfully.');
    }

    public function approve(Request $request): void
    {
        ApiResponse::success(CommissionService::approve($request, $request->params['id']), 'Commission approved — it is now available.');
    }

    public function reverse(Request $request): void
    {
        ApiResponse::success(CommissionService::reverse($request, $request->params['id']), 'Commission voided.');
    }

    public function restore(Request $request): void
    {
        ApiResponse::success(CommissionService::restore($request, $request->params['id']), 'Commission restored.');
    }

    /** The signed-in affiliate's own commissions only (never ?affiliate=). */
    public function mine(Request $request): void
    {
        $own = AffiliateService::requireOwn($request);
        ApiResponse::success(CommissionService::list($request, $own), 'Commissions retrieved successfully.');
    }

    public function mineShow(Request $request): void
    {
        $own = AffiliateService::requireOwn($request);
        ApiResponse::success(CommissionService::show($request, $request->params['id'], $own), 'Commission retrieved successfully.');
    }
}
