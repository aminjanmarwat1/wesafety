<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\ReferralRewardService;
use App\Services\ReferralService;

final class ReferralController
{
    /** Public: records a referral click (de-duplicated) and sets the visitor cookie. */
    public function track(Request $request): void
    {
        ApiResponse::success(ReferralService::track($request), 'Referral recorded.');
    }

    /** Public: is this a referral code we accept? */
    public function lookup(Request $request): void
    {
        ApiResponse::success(ReferralService::lookup((string) $request->query('code', '')), 'Referral code checked.');
    }

    public function index(Request $request): void
    {
        ApiResponse::success(ReferralService::list($request), 'Referrals retrieved successfully.');
    }

    /** Staff: commissions earned through referrals (referrals.view + commissions.view). */
    public function rewards(Request $request): void
    {
        ApiResponse::success(ReferralRewardService::rewards($request), 'Referral rewards retrieved successfully.');
    }

    public function show(Request $request): void
    {
        ApiResponse::success(ReferralService::show($request, $request->params['id']), 'Referral retrieved successfully.');
    }

    public function reject(Request $request): void
    {
        ApiResponse::success(ReferralService::reject($request, $request->params['id']), 'Referral rejected.');
    }

    public function restore(Request $request): void
    {
        ApiResponse::success(ReferralService::restore($request, $request->params['id']), 'Referral restored.');
    }
}
