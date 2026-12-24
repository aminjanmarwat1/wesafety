<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\TransactionService;

/**
 * Transactions: a read-only view over the financial records (payments, refunds, commissions,
 * payouts, wallet adjustments, loyalty points). Who sees what is decided by the session in
 * TransactionService::scope — there is no endpoint that writes anything.
 */
final class TransactionController
{
    public function index(Request $request): void
    {
        ApiResponse::success(TransactionService::list($request), 'Transactions retrieved successfully.');
    }

    public function stats(Request $request): void
    {
        ApiResponse::success(TransactionService::stats($request), 'Transaction totals retrieved successfully.');
    }

    public function show(Request $request): void
    {
        ApiResponse::success(TransactionService::show($request, $request->params['id']), 'Transaction retrieved successfully.');
    }

    public function export(Request $request): void
    {
        $file = TransactionService::export($request);
        ApiResponse::file($file['body'], $file['filename'], $file['mime']);
    }
}
