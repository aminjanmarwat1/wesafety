<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\HttpException;
use App\Core\Request;
use App\Middleware\PermissionMiddleware;
use App\Responses\ApiResponse;
use App\Services\EnrollmentService;
use App\Services\OrderService;
use App\Services\ReferralService;
use App\Services\SalesOrderService;
use App\Services\SalesService;

final class OrderController
{
    public function index(Request $request): void
    {
        ApiResponse::success(OrderService::list($request), 'Orders retrieved successfully.');
    }

    public function options(Request $request): void
    {
        self::denySalesAgent($request);
        ApiResponse::success(OrderService::options($request), 'Order options retrieved successfully.');
    }

    /** Student search for the Create order picker (same lookup the Enrollments form uses). */
    public function studentOptions(Request $request): void
    {
        self::denySalesAgent($request);
        // Each with the affiliate referral a new order would be attributed to (read-only in the form).
        $students = array_map(
            static fn (array $s) => $s + ['attribution' => ReferralService::attributionSummary((string) $s['id'])],
            EnrollmentService::studentOptions($request),
        );
        ApiResponse::success($students, 'Students retrieved successfully.');
    }

    public function show(Request $request): void
    {
        // A sales agent opens only orders they sold — anyone else's is reported as missing.
        if (SalesService::isAgent($request) && !SalesOrderService::ownsOrder($request->userId(), (string) $request->params['id'])) {
            throw HttpException::notFound('Order not found.');
        }
        $detail = OrderService::show($request->params['id']);
        // The payment ledger is only shown to users who may view payments.
        $detail['paymentsVisible'] = PermissionMiddleware::allows($request, 'payments.view');
        if (!$detail['paymentsVisible']) {
            $detail['payments'] = [];
        }
        ApiResponse::success($detail, 'Order retrieved successfully.');
    }

    public function store(Request $request): void
    {
        self::denySalesAgent($request);
        ApiResponse::success(OrderService::create($request), 'Order created.', 201);
    }

    public function update(Request $request): void
    {
        ApiResponse::success(OrderService::update($request, $request->params['id']), 'Order updated.');
    }

    public function cancel(Request $request): void
    {
        ApiResponse::success(OrderService::cancel($request, $request->params['id']), 'Order cancelled.');
    }

    public function complete(Request $request): void
    {
        ApiResponse::success(OrderService::complete($request, $request->params['id']), 'Order completed.');
    }

    public function refund(Request $request): void
    {
        ApiResponse::success(OrderService::refund($request, $request->params['id']), 'Refund recorded.');
    }

    public function addPayment(Request $request): void
    {
        ApiResponse::success(OrderService::addPayment($request, $request->params['id']), 'Payment recorded.', 201);
    }

    /** Sales agents place and see orders in the Sales portal (attributed to them), not here. */
    private static function denySalesAgent(Request $request): void
    {
        if (SalesService::isAgent($request)) {
            throw HttpException::forbidden('Sales agents place orders from the Sales portal.');
        }
    }

    public function enrollItem(Request $request): void
    {
        ApiResponse::success(
            OrderService::enrollItem($request, $request->params['id'], $request->params['itemId']),
            'Enrollment linked to the order.',
        );
    }
}
