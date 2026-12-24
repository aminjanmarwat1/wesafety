<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\StudentGroupService;

final class StudentGroupController
{
    public function index(Request $request): void
    {
        ApiResponse::success(StudentGroupService::list($request));
    }

    public function show(Request $request): void
    {
        ApiResponse::success(StudentGroupService::show($request->params['id']));
    }

    public function store(Request $request): void
    {
        ApiResponse::success(StudentGroupService::create($request), 'Group created.', 201);
    }

    public function update(Request $request): void
    {
        ApiResponse::success(StudentGroupService::update($request, $request->params['id']), 'Group updated.');
    }

    /** Archives the group. */
    public function destroy(Request $request): void
    {
        ApiResponse::success(StudentGroupService::archive($request, $request->params['id']), 'Group archived.');
    }

    public function addMembers(Request $request): void
    {
        ApiResponse::success(StudentGroupService::addMembers($request, $request->params['id']), 'Students added to the group.');
    }

    public function removeMember(Request $request): void
    {
        ApiResponse::success(
            StudentGroupService::removeMember($request, $request->params['id'], $request->params['studentId']),
            'Student removed from the group.',
        );
    }
}
