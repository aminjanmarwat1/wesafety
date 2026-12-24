<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\CommissionRuleService;

final class CommissionRuleController
{
    public function index(Request $request): void
    {
        ApiResponse::success(CommissionRuleService::list($request), 'Commission rules retrieved successfully.');
    }

    public function preview(Request $request): void
    {
        ApiResponse::success(CommissionRuleService::preview($request), 'Rule preview calculated.');
    }

    public function show(Request $request): void
    {
        ApiResponse::success(CommissionRuleService::show($request, $request->params['id']), 'Commission rule retrieved successfully.');
    }

    public function store(Request $request): void
    {
        ApiResponse::success(CommissionRuleService::create($request), 'Commission rule created.', 201);
    }

    public function update(Request $request): void
    {
        ApiResponse::success(CommissionRuleService::update($request, $request->params['id']), 'Commission rule updated.');
    }

    public function activate(Request $request): void
    {
        ApiResponse::success(CommissionRuleService::setStatus($request, $request->params['id'], true), 'Commission rule activated.');
    }

    public function deactivate(Request $request): void
    {
        ApiResponse::success(CommissionRuleService::setStatus($request, $request->params['id'], false), 'Commission rule made inactive.');
    }

    public function destroy(Request $request): void
    {
        CommissionRuleService::delete($request, $request->params['id']);
        ApiResponse::success(null, 'Commission rule deleted.');
    }
}
