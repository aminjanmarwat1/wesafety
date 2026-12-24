<?php
declare(strict_types=1);
namespace App\Controllers;
use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\MfaService;
final class MfaController
{
    private static function protect(): void { header('Cache-Control: no-store'); header('Pragma: no-cache'); }
    public function state(Request $request): void { self::protect(); ApiResponse::success(MfaService::state($request)); }
    public function begin(Request $request): void { self::protect(); ApiResponse::success(MfaService::begin($request)); }
    public function confirm(Request $request): void { self::protect(); ApiResponse::success(MfaService::confirm($request)); }
    public function cancel(Request $request): void { self::protect(); ApiResponse::success(MfaService::cancel($request)); }
    public function disable(Request $request): void { self::protect(); ApiResponse::success(MfaService::disable($request)); }
    public function recovery(Request $request): void { self::protect(); ApiResponse::success(MfaService::rotateRecovery($request)); }
}
