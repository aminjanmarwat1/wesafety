<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\SalesAgentService;

/** Staff management of sales agents (/api/sales-agents*, /api/sales-leads*). */
final class SalesAgentController
{
    public function index(Request $request): void
    {
        ApiResponse::success(SalesAgentService::list($request), 'Sales agents retrieved successfully.');
    }

    public function team(Request $request): void
    {
        ApiResponse::success(SalesAgentService::team($request), 'Team performance retrieved successfully.');
    }

    public function commissions(Request $request): void
    {
        ApiResponse::success(SalesAgentService::commissions($request), 'Sales commissions retrieved successfully.');
    }

    public function options(Request $request): void
    {
        ApiResponse::success(SalesAgentService::options($request), 'Sales agent options retrieved successfully.');
    }

    public function show(Request $request): void
    {
        ApiResponse::success(SalesAgentService::show($request, $request->params['id']), 'Sales agent retrieved successfully.');
    }

    public function store(Request $request): void
    {
        ApiResponse::success(SalesAgentService::create($request), 'Sales agent added.', 201);
    }

    public function update(Request $request): void
    {
        ApiResponse::success(SalesAgentService::update($request, $request->params['id']), 'Sales agent updated.');
    }

    public function setStatus(Request $request): void
    {
        ApiResponse::success(SalesAgentService::setStatus($request, $request->params['id']), 'Status updated.');
    }

    public function setTarget(Request $request): void
    {
        ApiResponse::success(SalesAgentService::setTarget($request, $request->params['id']), 'Target updated.');
    }

    public function setRate(Request $request): void
    {
        ApiResponse::success(SalesAgentService::setRate($request, $request->params['id']), 'Commission rate updated.');
    }

    public function addLead(Request $request): void
    {
        ApiResponse::success(SalesAgentService::addLead($request, $request->params['id']), 'Lead assigned.', 201);
    }

    public function setLeadStage(Request $request): void
    {
        ApiResponse::success(SalesAgentService::setLeadStage($request, $request->params['id'], $request->params['leadId']), 'Lead moved.');
    }

    public function assignLead(Request $request): void
    {
        ApiResponse::success(SalesAgentService::assignLead($request, $request->params['id']), 'Lead reassigned.');
    }
}
