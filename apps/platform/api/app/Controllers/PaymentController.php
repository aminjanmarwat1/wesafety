<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\OrderService;

/** Actions on one payment (by transaction reference). The order is returned afterwards. */
final class PaymentController
{
    public function confirm(Request $request): void
    {
        ApiResponse::success(OrderService::changePayment($request, $request->params['id'], 'confirm'), 'Payment verified.');
    }

    public function fail(Request $request): void
    {
        ApiResponse::success(OrderService::changePayment($request, $request->params['id'], 'fail'), 'Payment rejected.');
    }

    public function cancel(Request $request): void
    {
        ApiResponse::success(OrderService::changePayment($request, $request->params['id'], 'cancel'), 'Payment cancelled.');
    }

    public function refund(Request $request): void
    {
        $payment = OrderService::findPayment($request->params['id']);
        $number = (string) \App\Core\Database::value('SELECT order_number FROM orders WHERE id = ?', [(int) $payment['order_id']]);
        ApiResponse::success(OrderService::refund($request, $number, (string) $payment['transaction_ref']), 'Refund recorded.');
    }
}
