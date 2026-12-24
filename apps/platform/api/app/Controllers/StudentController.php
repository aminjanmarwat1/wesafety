<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\StudentImportService;
use App\Services\StudentService;

final class StudentController
{
    /** GET /api/students?q=&status=&course=&group=&enrollments=&enrollment_status=&registered=&registered_from=&registered_to=&sort=&dir=&page=&per_page= */
    public function index(Request $request): void
    {
        ApiResponse::success(StudentService::list($request));
    }

    /** GET /api/students/options — courses, groups, intakes, statuses for forms and filters. */
    public function options(Request $request): void
    {
        ApiResponse::success(StudentService::options());
    }

    /** GET /api/students/{id} — {id} is the learner number, e.g. STU-10482. */
    public function show(Request $request): void
    {
        ApiResponse::success(StudentService::show($request->params['id']));
    }

    /** POST /api/students */
    public function store(Request $request): void
    {
        ApiResponse::success(StudentService::create($request), 'Student created.', 201);
    }

    /** PUT /api/students/{id} */
    public function update(Request $request): void
    {
        ApiResponse::success(StudentService::update($request, $request->params['id']), 'Student updated.');
    }

    public function activate(Request $request): void
    {
        ApiResponse::success(StudentService::setStatus($request, $request->params['id'], 'active'), 'Student activated.');
    }

    public function deactivate(Request $request): void
    {
        ApiResponse::success(StudentService::setStatus($request, $request->params['id'], 'inactive'), 'Student deactivated.');
    }

    public function suspend(Request $request): void
    {
        ApiResponse::success(StudentService::setStatus($request, $request->params['id'], 'suspended'), 'Student suspended.');
    }

    /** POST /api/students/{id}/enroll {courseId, intake} */
    public function enroll(Request $request): void
    {
        ApiResponse::success(StudentService::enroll($request, $request->params['id']), 'Student enrolled.');
    }

    /** DELETE /api/students/{id} — archives (soft delete); linked records are kept. */
    public function destroy(Request $request): void
    {
        ApiResponse::success(StudentService::archive($request, $request->params['id']), 'Student archived.');
    }

    /** POST /api/students/bulk {action: activate|deactivate|suspend|pending|archive|assign_group, ids[], groupId?} */
    public function bulk(Request $request): void
    {
        ApiResponse::success(StudentService::bulk($request), 'Students updated.');
    }

    /** POST /api/students/import {csv, mapping, dryRun, defaultGroupId?} */
    public function import(Request $request): void
    {
        $result = StudentImportService::run($request);
        ApiResponse::success($result, $result['dryRun'] ? 'Import preview ready.' : 'Import finished.');
    }
}
