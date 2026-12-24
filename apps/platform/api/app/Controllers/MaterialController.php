<?php
declare(strict_types=1);
namespace App\Controllers;
use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\MaterialService;
final class MaterialController
{
    public function index(Request $request): void { ApiResponse::success(MaterialService::listing($request)); }
    public function store(Request $request): void { ApiResponse::success(MaterialService::save($request),'Material saved.',201); }
    public function update(Request $request): void { ApiResponse::success(MaterialService::save($request,$request->params['id']),'Material saved.'); }
    public function download(Request $request): void { MaterialService::download($request,$request->params['id']); }
}
