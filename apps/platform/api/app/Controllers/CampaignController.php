<?php
declare(strict_types=1);
namespace App\Controllers;
use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\CampaignService;
final class CampaignController
{
    public function index(Request $request): void { ApiResponse::success(CampaignService::listing($request)); }
    public function store(Request $request): void { ApiResponse::success(CampaignService::save($request), 'Campaign saved.', 201); }
    public function update(Request $request): void { ApiResponse::success(CampaignService::save($request, $request->params['id']), 'Campaign saved.'); }
}
