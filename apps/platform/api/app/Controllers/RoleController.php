<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Models\Permission;
use App\Responses\ApiResponse;
use App\Services\PermissionCatalogue;
use App\Services\RoleService;

/** Roles & permissions — Super Admin only (routes use `auth:super_admin` and roles.view / roles.edit). */
final class RoleController
{
    /** GET /api/roles — every role with its flags, member count, permission names and what may be changed. */
    public function index(Request $request): void
    {
        ApiResponse::success(RoleService::list($request));
    }

    /** GET /api/roles/{id} — numeric id or slug. */
    public function show(Request $request): void
    {
        ApiResponse::success(RoleService::show($request->params['id'], $request));
    }

    /** GET /api/roles/{id}/permissions */
    public function permissions(Request $request): void
    {
        $role = RoleService::show($request->params['id'], $request);
        ApiResponse::success(['role' => $role['slug'], 'permissions' => $role['permissions'], 'version' => $role['permissionsVersion']]);
    }

    /** PUT /api/roles/{id}/permissions  {"permissions": ["orders.view", …], "version"?: "…", "confirm"?: true} */
    public function updatePermissions(Request $request): void
    {
        ApiResponse::success(RoleService::updatePermissions($request, $request->params['id']), 'Permissions saved.');
    }

    /** POST /api/roles/{id}/permissions/{permission}  {"confirm"?: true} */
    public function grant(Request $request): void
    {
        ApiResponse::success(RoleService::grant($request, $request->params['id'], $request->params['permission']), 'Permission granted.');
    }

    /** DELETE /api/roles/{id}/permissions/{permission} */
    public function revoke(Request $request): void
    {
        ApiResponse::success(RoleService::revoke($request, $request->params['id'], $request->params['permission']), 'Permission revoked.');
    }

    /** GET /api/roles/{id}/history */
    public function history(Request $request): void
    {
        ApiResponse::success(RoleService::history($request->params['id']));
    }

    /** GET /api/permissions — every stored permission, with its catalogue flags. */
    public function allPermissions(Request $request): void
    {
        ApiResponse::success(array_map(static function (array $p): array {
            $c = PermissionCatalogue::get((string) $p['name']);
            return Permission::present($p) + [
                'scope' => $c['scope'] ?? [],
                'sensitive' => PermissionCatalogue::isSensitive((string) $p['name']),
                'enforced' => $c['enforced'] ?? false,
                'reserved' => PermissionCatalogue::isReserved((string) $p['name']),
                'known' => $c !== null,
            ];
        }, Permission::all()));
    }

    /** GET /api/permissions/catalogue — the permission catalogue for the Roles & Permissions page. */
    public function catalogue(Request $request): void
    {
        ApiResponse::success(RoleService::catalogue());
    }
}
