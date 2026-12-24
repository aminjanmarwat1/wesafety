<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\HttpException;
use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\EnrollmentService;
use App\Services\SalesOrderService;
use App\Services\SalesService;

final class EnrollmentController
{
    public function index(Request $request): void
    {
        ApiResponse::success(EnrollmentService::list($request), 'Enrollments retrieved successfully.');
    }

    public function options(Request $request): void
    {
        ApiResponse::success(EnrollmentService::options(), 'Enrollment options retrieved successfully.');
    }

    public function studentOptions(Request $request): void
    {
        self::denySalesAgent($request);
        ApiResponse::success(EnrollmentService::studentOptions($request), 'Students retrieved successfully.');
    }

    public function show(Request $request): void
    {
        // A sales agent opens only seats on orders they sold — anyone else's is reported as missing.
        if (SalesService::isAgent($request) && !SalesOrderService::ownsEnrollment($request->userId(), (string) $request->params['id'])) {
            throw HttpException::notFound('Enrollment not found.');
        }
        ApiResponse::success(EnrollmentService::show($request->params['id']), 'Enrollment retrieved successfully.');
    }

    public function store(Request $request): void
    {
        self::denySalesAgent($request);
        ApiResponse::success(EnrollmentService::create($request), 'Enrollment created.', 201);
    }

    /** Sales agents enroll their customers from the Sales portal (seats come with their orders). */
    private static function denySalesAgent(Request $request): void
    {
        if (SalesService::isAgent($request)) {
            throw HttpException::forbidden('Sales agents enroll customers from the Sales portal.');
        }
    }

    public function update(Request $request): void
    {
        ApiResponse::success(EnrollmentService::update($request, $request->params['id']), 'Enrollment updated.');
    }

    public function activate(Request $request): void
    {
        ApiResponse::success(EnrollmentService::changeStatus($request, $request->params['id'], 'active'), 'Enrollment activated.');
    }

    public function suspend(Request $request): void
    {
        ApiResponse::success(EnrollmentService::changeStatus($request, $request->params['id'], 'suspended'), 'Enrollment suspended.');
    }

    public function complete(Request $request): void
    {
        ApiResponse::success(EnrollmentService::changeStatus($request, $request->params['id'], 'completed'), 'Enrollment completed.');
    }

    public function cancel(Request $request): void
    {
        ApiResponse::success(EnrollmentService::changeStatus($request, $request->params['id'], 'cancelled'), 'Enrollment cancelled.');
    }
}
