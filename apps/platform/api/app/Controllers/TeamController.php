<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\TeamService;
use App\Services\UserRoleService;

final class TeamController
{
    /** GET /api/team?q=&role=&department=&status=&sort=&dir=&page=&per_page= */
    public function index(Request $request): void
    {
        ApiResponse::success(TeamService::list($request));
    }

    /** GET /api/team/{id} — member, activity timeline and activity summary. */
    public function show(Request $request): void
    {
        ApiResponse::success(TeamService::show($request->params['id']));
    }

    /** POST /api/team */
    public function store(Request $request): void
    {
        ApiResponse::success(TeamService::create($request), 'Team member created.', 201);
    }

    /** PUT /api/team/{id} */
    public function update(Request $request): void
    {
        ApiResponse::success(TeamService::update($request, $request->params['id']), 'Changes saved.');
    }

    /** DELETE /api/team/{id} — soft delete. */
    public function destroy(Request $request): void
    {
        ApiResponse::success(TeamService::delete($request, $request->params['id']), 'Team member deleted.');
    }

    /** POST /api/team/{id}/restore — undo a delete. */
    public function restore(Request $request): void
    {
        ApiResponse::success(TeamService::restore($request, $request->params['id']), 'Team member restored.');
    }

    /** POST /api/team/{id}/activate */
    public function activate(Request $request): void
    {
        ApiResponse::success(TeamService::setStatus($request, $request->params['id'], 'active'), 'Team member activated.');
    }

    /** POST /api/team/{id}/deactivate */
    public function deactivate(Request $request): void
    {
        ApiResponse::success(TeamService::setStatus($request, $request->params['id'], 'inactive'), 'Team member deactivated.');
    }

    /** POST /api/team/{id}/reset-password */
    public function resetPassword(Request $request): void
    {
        ApiResponse::success(TeamService::resetPassword($request, $request->params['id']), 'Password reset.');
    }

    /** GET /api/team/{id}/roles — assigned roles, available portals, permission summary, roles that can be added. */
    public function roles(Request $request): void
    {
        ApiResponse::success(UserRoleService::show($request->params['id']));
    }

    /** POST /api/team/{id}/roles {role, confirm?} — add an additional role (Stage 1.3.2). */
    public function grantRole(Request $request): void
    {
        ApiResponse::success(UserRoleService::grant($request, $request->params['id']), 'Role added.', 201);
    }

    /** DELETE /api/team/{id}/roles/{role} — remove an additional role. */
    public function revokeRole(Request $request): void
    {
        ApiResponse::success(UserRoleService::revoke($request, $request->params['id'], $request->params['role']), 'Role removed.');
    }
}
