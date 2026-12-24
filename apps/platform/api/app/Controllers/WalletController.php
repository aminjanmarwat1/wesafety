<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\WalletReconciliationService;
use App\Services\WalletService;

final class WalletController
{
    // ---------------------------------------------------------------- the signed-in affiliate (own wallet only)

    public function mine(Request $request): void
    {
        ApiResponse::success(WalletService::mine($request), 'Wallet retrieved successfully.');
    }

    public function mineStats(Request $request): void
    {
        ApiResponse::success(WalletService::mineStats($request), 'Wallet summary retrieved successfully.');
    }

    public function mineTransactions(Request $request): void
    {
        ApiResponse::success(WalletService::mineTransactions($request), 'Wallet transactions retrieved successfully.');
    }

    /** GET /api/wallet/{id} — own wallet for affiliates, any wallet for staff with wallets.view. */
    public function find(Request $request): void
    {
        ApiResponse::success(WalletService::find($request, $request->params['id']), 'Wallet retrieved successfully.');
    }

    // ---------------------------------------------------------------- staff

    public function index(Request $request): void
    {
        ApiResponse::success(WalletService::list($request), 'Wallets retrieved successfully.');
    }

    public function stats(Request $request): void
    {
        ApiResponse::success(WalletService::stats($request), 'Wallet summary retrieved successfully.');
    }

    public function transactions(Request $request): void
    {
        ApiResponse::success(WalletService::transactions($request), 'Wallet transactions retrieved successfully.');
    }

    public function reconciliation(Request $request): void
    {
        ApiResponse::success(WalletReconciliationService::run($request), 'Wallet reconciliation complete.');
    }

    public function show(Request $request): void
    {
        ApiResponse::success(WalletService::show($request, $request->params['id']), 'Wallet retrieved successfully.');
    }

    public function walletTransactions(Request $request): void
    {
        ApiResponse::success(WalletService::transactions($request, $request->params['id']), 'Wallet transactions retrieved successfully.');
    }

    public function adjust(Request $request): void
    {
        $result = WalletService::applyAdjustment($request, $request->params['id']);
        ApiResponse::success($result, $result['duplicate'] ? 'This adjustment was already recorded.' : 'Adjustment recorded.', $result['duplicate'] ? 200 : 201);
    }

    public function status(Request $request): void
    {
        ApiResponse::success(WalletService::setStatus($request, $request->params['id']), 'Wallet status updated.');
    }
}
