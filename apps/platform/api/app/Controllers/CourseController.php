<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\CourseCategoryService;
use App\Services\CourseInstructorService;
use App\Services\CourseService;

final class CourseController
{
    public function index(Request $request): void
    {
        ApiResponse::success(CourseService::list($request), 'Courses retrieved successfully.');
    }

    public function show(Request $request): void
    {
        ApiResponse::success(CourseService::show($request->params['id']), 'Course retrieved successfully.');
    }

    public function store(Request $request): void
    {
        ApiResponse::success(CourseService::create($request), 'Course created.', 201);
    }

    public function update(Request $request): void
    {
        ApiResponse::success(CourseService::update($request, $request->params['id']), 'Course updated.');
    }

    public function activate(Request $request): void
    {
        ApiResponse::success(CourseService::changeStatus($request, $request->params['id'], 'active'), 'Course activated.');
    }

    public function deactivate(Request $request): void
    {
        ApiResponse::success(CourseService::changeStatus($request, $request->params['id'], 'inactive'), 'Course deactivated.');
    }

    public function archive(Request $request): void
    {
        ApiResponse::success(CourseService::changeStatus($request, $request->params['id'], 'archived'), 'Course archived.');
    }

    public function duplicate(Request $request): void
    {
        ApiResponse::success(CourseService::duplicate($request, $request->params['id']), 'Course duplicated as a draft.', 201);
    }

    /** Permanently deletes a course nothing refers to; anything with history must be archived. */
    public function destroy(Request $request): void
    {
        ApiResponse::success(CourseService::delete($request, $request->params['id']), 'Course deleted.');
    }

    public function uploadImage(Request $request): void
    {
        ApiResponse::success(CourseService::uploadImage($request, $request->params['id']), 'Course image updated.');
    }

    public function removeImage(Request $request): void
    {
        ApiResponse::success(CourseService::removeImage($request, $request->params['id']), 'Course image removed.');
    }

    // ---------------------------------------------------------------- categories

    public function categories(Request $request): void
    {
        ApiResponse::success(CourseCategoryService::list(), 'Categories retrieved successfully.');
    }

    public function storeCategory(Request $request): void
    {
        ApiResponse::success(CourseCategoryService::create($request), 'Category created.', 201);
    }

    public function updateCategory(Request $request): void
    {
        ApiResponse::success(CourseCategoryService::update($request, $request->params['id']), 'Category updated.');
    }

    public function destroyCategory(Request $request): void
    {
        ApiResponse::success(CourseCategoryService::delete($request, $request->params['id']), 'Category deleted.');
    }

    // ---------------------------------------------------------------- instructors

    public function instructors(Request $request): void
    {
        ApiResponse::success(CourseInstructorService::list(), 'Instructors retrieved successfully.');
    }

    public function storeInstructor(Request $request): void
    {
        ApiResponse::success(CourseInstructorService::create($request), 'Instructor added.', 201);
    }

    public function updateInstructor(Request $request): void
    {
        ApiResponse::success(CourseInstructorService::update($request, $request->params['id']), 'Instructor updated.');
    }

    public function destroyInstructor(Request $request): void
    {
        ApiResponse::success(CourseInstructorService::delete($request, $request->params['id']), 'Instructor removed.');
    }
}
