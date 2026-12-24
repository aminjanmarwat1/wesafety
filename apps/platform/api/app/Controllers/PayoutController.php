<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\PayoutService;

final class PayoutController
{
    // ---------------------------------------------------------------- the signed-in affiliate (own payouts only)

    public function mine(Request $request): void
    {
        ApiResponse::success(PayoutService::list($request, PayoutService::own($request)), 'Payouts retrieved successfully.');
    }

    public function mineShow(Request $request): void
    {
        ApiResponse::success(PayoutService::show($request, $request->params['id'], PayoutService::own($request)), 'Payout retrieved successfully.');
    }

    public function request(Request $request): void
    {
        $result = PayoutService::requestOwn($request);
        ApiResponse::success($result, $result['duplicate'] ? 'This payout request was already submitted.' : 'Payout requested.', $result['duplicate'] ? 200 : 201);
    }

    public function mineCancel(Request $request): void
    {
        ApiResponse::success(PayoutService::cancel($request, $request->params['id'], PayoutService::own($request)), 'Payout request cancelled.');
    }

    // ---------------------------------------------------------------- staff

    public function index(Request $request): void
    {
        ApiResponse::success(PayoutService::list($request), 'Payouts retrieved successfully.');
    }

    public function stats(Request $request): void
    {
        ApiResponse::success(PayoutService::stats($request), 'Payout summary retrieved successfully.');
    }

    /** GET /api/payouts/options — affiliates get their eligibility, staff need payouts.view. */
    public function options(Request $request): void
    {
        ApiResponse::success(PayoutService::options($request), 'Payout options retrieved successfully.');
    }

    public function show(Request $request): void
    {
        ApiResponse::success(PayoutService::show($request, $request->params['id']), 'Payout retrieved successfully.');
    }

    public function store(Request $request): void
    {
        $result = PayoutService::createForAffiliate($request);
        ApiResponse::success($result, $result['duplicate'] ? 'This payout was already created.' : 'Payout created.', $result['duplicate'] ? 200 : 201);
    }

    public function review(Request $request): void
    {
        ApiResponse::success(PayoutService::review($request, $request->params['id']), 'Review started.');
    }

    public function approve(Request $request): void
    {
        ApiResponse::success(PayoutService::approve($request, $request->params['id']), 'Payout approved.');
    }

    public function reject(Request $request): void
    {
        ApiResponse::success(PayoutService::reject($request, $request->params['id']), 'Payout rejected — the amount is back in the wallet.');
    }

    public function cancel(Request $request): void
    {
        ApiResponse::success(PayoutService::cancel($request, $request->params['id']), 'Payout cancelled — the amount is back in the wallet.');
    }

    public function process(Request $request): void
    {
        ApiResponse::success(PayoutService::process($request, $request->params['id']), 'Payout sent for payment.');
    }

    public function complete(Request $request): void
    {
        ApiResponse::success(PayoutService::complete($request, $request->params['id']), 'Payout marked as paid.');
    }

    public function fail(Request $request): void
    {
        ApiResponse::success(PayoutService::fail($request, $request->params['id']), 'Payout marked as failed — the amount is back in the wallet.');
    }
}
