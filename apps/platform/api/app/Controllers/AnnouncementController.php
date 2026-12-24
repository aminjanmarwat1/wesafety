<?php
declare(strict_types=1);
namespace App\Controllers;
use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\AnnouncementService;

final class AnnouncementController
{
    public function index(Request $request): void { ApiResponse::success(AnnouncementService::listing($request)); }
    public function store(Request $request): void { ApiResponse::success(AnnouncementService::save($request), 'Announcement saved.', 201); }
    public function update(Request $request): void { ApiResponse::success(AnnouncementService::save($request, $request->params['id']), 'Announcement saved.'); }
}
