<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\AffiliateLinkService;

/** Affiliates reach their own links; staff are checked against affiliate_links.* in the service. */
final class AffiliateLinkController
{
    public function index(Request $request): void
    {
        ApiResponse::success(AffiliateLinkService::list($request), 'Referral links retrieved successfully.');
    }

    public function show(Request $request): void
    {
        ApiResponse::success(AffiliateLinkService::show($request, $request->params['id']), 'Referral link retrieved successfully.');
    }

    public function store(Request $request): void
    {
        ApiResponse::success(AffiliateLinkService::create($request), 'Referral link created.', 201);
    }

    public function update(Request $request): void
    {
        ApiResponse::success(AffiliateLinkService::update($request, $request->params['id']), 'Referral link updated.');
    }

    public function activate(Request $request): void
    {
        ApiResponse::success(AffiliateLinkService::setStatus($request, $request->params['id'], true), 'Referral link turned on.');
    }

    public function deactivate(Request $request): void
    {
        ApiResponse::success(AffiliateLinkService::setStatus($request, $request->params['id'], false), 'Referral link turned off.');
    }
}
