<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\SalesCommissionService;
use App\Services\SalesInsightsService;
use App\Services\SalesLeadService;
use App\Services\SalesOrderService;
use App\Services\SalesService;
use App\Services\SalesWalletService;

/** The signed-in sales agent's own portal (/api/sales/*). Every service call scopes to the session's user. */
final class SalesController
{
    public function meta(Request $request): void
    {
        ApiResponse::success(SalesService::meta($request), 'Sales options retrieved successfully.');
    }

    public function dashboard(Request $request): void
    {
        ApiResponse::success(SalesInsightsService::dashboard($request), 'Dashboard retrieved successfully.');
    }

    // ---------------------------------------------------------------- leads

    public function leads(Request $request): void
    {
        ApiResponse::success(SalesLeadService::list($request), 'Leads retrieved successfully.');
    }

    public function leadOptions(Request $request): void
    {
        ApiResponse::success(SalesLeadService::options($request), 'Leads retrieved successfully.');
    }

    public function lead(Request $request): void
    {
        ApiResponse::success(SalesLeadService::show($request, $request->params['id']), 'Lead retrieved successfully.');
    }

    public function createLead(Request $request): void
    {
        ApiResponse::success(SalesLeadService::create($request), 'Lead created.', 201);
    }

    public function updateLead(Request $request): void
    {
        ApiResponse::success(SalesLeadService::update($request, $request->params['id']), 'Lead updated.');
    }

    public function moveLead(Request $request): void
    {
        ApiResponse::success(SalesLeadService::move($request, $request->params['id']), 'Lead moved.');
    }

    public function logContact(Request $request): void
    {
        ApiResponse::success(SalesLeadService::logContact($request, $request->params['id']), 'Contact logged.');
    }

    public function markLost(Request $request): void
    {
        ApiResponse::success(SalesLeadService::markLost($request, $request->params['id']), 'Lead marked as lost.');
    }

    public function convertLead(Request $request): void
    {
        ApiResponse::success(SalesOrderService::convertLead($request, $request->params['id']), 'Lead converted.', 201);
    }

    public function recordFollowUp(Request $request): void
    {
        ApiResponse::success(SalesLeadService::recordFollowUp($request), 'Follow-up scheduled.', 201);
    }

    public function completeFollowUp(Request $request): void
    {
        ApiResponse::success(SalesLeadService::completeFollowUp($request, $request->params['id']), 'Follow-up done.');
    }

    // ---------------------------------------------------------------- customers

    public function customers(Request $request): void
    {
        ApiResponse::success(SalesLeadService::customers($request), 'Customers retrieved successfully.');
    }

    public function customer(Request $request): void
    {
        ApiResponse::success(SalesLeadService::customer($request, $request->params['id']), 'Customer retrieved successfully.');
    }

    public function addCustomer(Request $request): void
    {
        ApiResponse::success(SalesLeadService::addCustomer($request), 'Customer added.', 201);
    }

    public function updateCustomer(Request $request): void
    {
        ApiResponse::success(SalesLeadService::updateCustomer($request, $request->params['id']), 'Customer updated.');
    }

    public function enroll(Request $request): void
    {
        ApiResponse::success(SalesOrderService::enroll($request, $request->params['id']), 'Placed in the batch.');
    }

    // ---------------------------------------------------------------- orders & enrollments

    public function orders(Request $request): void
    {
        ApiResponse::success(SalesOrderService::list($request), 'Orders retrieved successfully.');
    }

    public function orderParties(Request $request): void
    {
        ApiResponse::success(SalesOrderService::parties($request), 'Customers and leads retrieved successfully.');
    }

    public function order(Request $request): void
    {
        ApiResponse::success(SalesOrderService::show($request, $request->params['id']), 'Order retrieved successfully.');
    }

    public function createOrder(Request $request): void
    {
        ApiResponse::success(SalesOrderService::create($request), 'Order created.', 201);
    }

    public function markPaid(Request $request): void
    {
        ApiResponse::success(SalesOrderService::markPaid($request, $request->params['id']), 'Payment recorded — awaiting verification.');
    }

    public function enrollments(Request $request): void
    {
        ApiResponse::success(SalesOrderService::enrollments($request), 'Enrollments retrieved successfully.');
    }

    public function enrollment(Request $request): void
    {
        ApiResponse::success(SalesOrderService::enrollment($request, $request->params['id']), 'Enrollment retrieved successfully.');
    }

    // ---------------------------------------------------------------- performance & targets

    public function performance(Request $request): void
    {
        ApiResponse::success(SalesInsightsService::performance($request), 'Performance retrieved successfully.');
    }

    public function targets(Request $request): void
    {
        ApiResponse::success(SalesInsightsService::targets($request), 'Targets retrieved successfully.');
    }

    // ---------------------------------------------------------------- money

    public function commissions(Request $request): void
    {
        ApiResponse::success(SalesCommissionService::list($request), 'Commissions retrieved successfully.');
    }

    public function commission(Request $request): void
    {
        ApiResponse::success(SalesCommissionService::show($request, $request->params['id']), 'Commission retrieved successfully.');
    }

    public function wallet(Request $request): void
    {
        ApiResponse::success(SalesWalletService::wallet($request), 'Wallet retrieved successfully.');
    }

    public function transactions(Request $request): void
    {
        ApiResponse::success(SalesWalletService::ledger($request), 'Transactions retrieved successfully.');
    }

    public function transaction(Request $request): void
    {
        ApiResponse::success(SalesWalletService::ledgerEntry($request, $request->params['id']), 'Transaction retrieved successfully.');
    }

    public function payouts(Request $request): void
    {
        ApiResponse::success(SalesWalletService::payouts($request), 'Payouts retrieved successfully.');
    }

    public function payout(Request $request): void
    {
        ApiResponse::success(SalesWalletService::payout($request, $request->params['id']), 'Payout retrieved successfully.');
    }

    public function requestPayout(Request $request): void
    {
        $r = SalesWalletService::requestPayout($request);
        ApiResponse::success($r, $r['duplicate'] ? 'This payout request was already submitted.' : 'Payout requested.', $r['duplicate'] ? 200 : 201);
    }

    public function cancelPayout(Request $request): void
    {
        ApiResponse::success(SalesWalletService::cancelPayout($request, $request->params['id']), 'Payout request cancelled.');
    }

    // ---------------------------------------------------------------- profile

    public function profile(Request $request): void
    {
        ApiResponse::success(SalesWalletService::profile($request), 'Profile retrieved successfully.');
    }

    public function updateProfile(Request $request): void
    {
        ApiResponse::success(SalesWalletService::updateProfile($request), 'Profile updated.');
    }

    public function revokeSessions(Request $request): void
    {
        ApiResponse::success(SalesWalletService::revokeSessions($request), 'Sessions signed out.');
    }
}
