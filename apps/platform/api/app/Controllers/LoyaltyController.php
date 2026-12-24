<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\LoyaltyReconciliationService;
use App\Services\LoyaltyService;

final class LoyaltyController
{
    // ---------------------------------------------------------------- the signed-in learner (own account only)

    public function mine(Request $request): void
    {
        ApiResponse::success(LoyaltyService::mine($request), 'Loyalty account retrieved successfully.');
    }

    public function mineTransactions(Request $request): void
    {
        ApiResponse::success(LoyaltyService::mineTransactions($request), 'Points history retrieved successfully.');
    }

    public function mineRedemption(Request $request): void
    {
        ApiResponse::success(LoyaltyService::mineRedemption($request, $request->params['id']), 'Redemption retrieved successfully.');
    }

    public function redeem(Request $request): void
    {
        $result = LoyaltyService::redeemOwn($request);
        ApiResponse::success($result, $result['duplicate'] ? 'This reward was already requested.' : 'Reward redeemed.', $result['duplicate'] ? 200 : 201);
    }

    public function cancelOwn(Request $request): void
    {
        ApiResponse::success(LoyaltyService::cancelOwn($request, $request->params['id']), 'Request cancelled — your points are back.');
    }

    // ---------------------------------------------------------------- staff

    public function stats(Request $request): void
    {
        ApiResponse::success(LoyaltyService::overview(), 'Loyalty overview retrieved successfully.');
    }

    public function options(Request $request): void
    {
        ApiResponse::success(LoyaltyService::options($request), 'Loyalty options retrieved successfully.');
    }

    public function members(Request $request): void
    {
        ApiResponse::success(LoyaltyService::members($request), 'Members retrieved successfully.');
    }

    public function member(Request $request): void
    {
        ApiResponse::success(LoyaltyService::memberDetail($request->params['id']), 'Member retrieved successfully.');
    }

    public function adjust(Request $request): void
    {
        $result = LoyaltyService::adjust($request, $request->params['id']);
        ApiResponse::success($result, $result['duplicate'] ? 'This adjustment was already recorded.' : 'Points adjusted.', $result['duplicate'] ? 200 : 201);
    }

    public function transactions(Request $request): void
    {
        ApiResponse::success(LoyaltyService::transactions($request), 'Points activity retrieved successfully.');
    }

    public function reconciliation(Request $request): void
    {
        ApiResponse::success(LoyaltyReconciliationService::run($request), 'Loyalty reconciliation complete.');
    }

    public function rules(Request $request): void
    {
        ApiResponse::success(LoyaltyService::rules(), 'Earning rules retrieved successfully.');
    }

    public function updateRule(Request $request): void
    {
        ApiResponse::success(LoyaltyService::updateRule($request, $request->params['key']), 'Earning rule updated.');
    }

    public function settings(Request $request): void
    {
        ApiResponse::success(LoyaltyService::settings(), 'Redemption settings retrieved successfully.');
    }

    public function saveSettings(Request $request): void
    {
        ApiResponse::success(LoyaltyService::saveSettings($request), 'Redemption settings saved.');
    }

    public function rewards(Request $request): void
    {
        ApiResponse::success(LoyaltyService::rewards($request), 'Rewards retrieved successfully.');
    }

    public function reward(Request $request): void
    {
        ApiResponse::success(LoyaltyService::reward($request->params['id']), 'Reward retrieved successfully.');
    }

    public function createReward(Request $request): void
    {
        ApiResponse::success(LoyaltyService::createReward($request), 'Reward created.', 201);
    }

    public function updateReward(Request $request): void
    {
        ApiResponse::success(LoyaltyService::updateReward($request, $request->params['id']), 'Reward updated.');
    }

    public function rewardStatus(Request $request): void
    {
        ApiResponse::success(LoyaltyService::setRewardStatus($request, $request->params['id']), 'Reward status updated.');
    }

    public function deleteReward(Request $request): void
    {
        LoyaltyService::deleteReward($request, $request->params['id']);
        ApiResponse::success(null, 'Reward deleted.');
    }

    public function redemptions(Request $request): void
    {
        ApiResponse::success(LoyaltyService::redemptions($request), 'Redemptions retrieved successfully.');
    }

    public function redemption(Request $request): void
    {
        ApiResponse::success(LoyaltyService::redemption($request->params['id'], null, $request), 'Redemption retrieved successfully.');
    }

    public function approve(Request $request): void
    {
        ApiResponse::success(LoyaltyService::approve($request, $request->params['id']), 'Redemption approved.');
    }

    public function complete(Request $request): void
    {
        ApiResponse::success(LoyaltyService::complete($request, $request->params['id']), 'Redemption marked delivered.');
    }

    public function reject(Request $request): void
    {
        ApiResponse::success(LoyaltyService::reject($request, $request->params['id']), 'Redemption rejected — the points are back with the member.');
    }
}
