<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\AffiliateService;

final class AffiliateController
{
    public function index(Request $request): void
    {
        ApiResponse::success(AffiliateService::list($request), 'Affiliates retrieved successfully.');
    }

    public function show(Request $request): void
    {
        ApiResponse::success(AffiliateService::show($request, $request->params['id']), 'Affiliate retrieved successfully.');
    }

    public function store(Request $request): void
    {
        ApiResponse::success(AffiliateService::create($request), 'Affiliate created.', 201);
    }

    public function update(Request $request): void
    {
        ApiResponse::success(AffiliateService::update($request, $request->params['id']), 'Affiliate updated.');
    }

    public function approve(Request $request): void
    {
        ApiResponse::success(AffiliateService::approve($request, $request->params['id']), 'Affiliate approved.');
    }

    public function reject(Request $request): void
    {
        ApiResponse::success(AffiliateService::reject($request, $request->params['id']), 'Affiliate rejected.');
    }

    public function suspend(Request $request): void
    {
        ApiResponse::success(AffiliateService::suspend($request, $request->params['id']), 'Affiliate suspended.');
    }

    public function activate(Request $request): void
    {
        ApiResponse::success(AffiliateService::activate($request, $request->params['id']), 'Affiliate activated.');
    }

    public function deactivate(Request $request): void
    {
        ApiResponse::success(AffiliateService::deactivate($request, $request->params['id']), 'Affiliate deactivated.');
    }

    public function performance(Request $request): void
    {
        ApiResponse::success(AffiliateService::performance($request, false), 'Affiliate performance retrieved successfully.');
    }

    /** Public application form. */
    public function register(Request $request): void
    {
        ApiResponse::success(AffiliateService::register($request), "Thanks for applying. We'll review your application — you can sign in once it's approved.", 201);
    }

    public function me(Request $request): void
    {
        ApiResponse::success(AffiliateService::me($request), 'Affiliate profile retrieved successfully.');
    }

    public function updateMe(Request $request): void
    {
        ApiResponse::success(AffiliateService::updateMe($request), 'Profile updated.');
    }

    public function myPerformance(Request $request): void
    {
        ApiResponse::success(AffiliateService::performance($request, true), 'Performance retrieved successfully.');
    }
}
