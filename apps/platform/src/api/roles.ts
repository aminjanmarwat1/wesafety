/**
 * Roles & permissions (/api/roles, /api/permissions/catalogue) — Super Admin only.
 *
 * Stage 1.3.4: nothing about permissions is defined here any more. The list of permissions, their labels,
 * the portal each one works in, which are sensitive, which nothing checks yet and every role's defaults all
 * come from the API's central catalogue (api/app/Services/PermissionCatalogue.php); which role holds which
 * permission comes from the database. The API decides every request; this page only edits that data.
 */

import { http } from "./client";

export interface CataloguePermission {
  /** e.g. "orders.view" */
  name: string;
  action: string;
  /** "View", "Create"… for the four standard actions; the description for the others. */
  label: string;
  description: string;
  /** One of view / create / edit / delete (shown in the matrix columns). */
  crud: boolean;
  /** Portal applications whose API checks this permission (e.g. ["admin"], ["admin", "sales_agent"]). */
  scope: string[];
  sensitive: boolean;
  /** False when no route, service or page checks it yet (granting it has no effect today). */
  enforced: boolean;
  reserved: boolean;
  /** The permission this one needs (its module's View), or null. */
  requires: string | null;
}

export interface CatalogueModule {
  slug: string;
  label: string;
  group: string;
  scope: string[];
  reserved: boolean;
  permissions: CataloguePermission[];
}

export interface PermissionCatalogue {
  actions: string[];
  /** Portal application → label, e.g. { admin: "Admin portal" }. */
  portals: Record<string, string>;
  reservedModules: string[];
  sensitiveActions: string[];
  modules: CatalogueModule[];
  /** Permissions stored in the database that the catalogue doesn't know (they grant nothing). */
  unrecognised: string[];
}

export interface ApiRoleInfo {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  isSystemRole: boolean;
  isProtected: boolean;
  isAssignable: boolean;
  portal: string;
  status: string;
  usersCount: number;
  permissions: string[];
  /** Fingerprint of `permissions`; sent back on save so a change made meanwhile isn't overwritten. */
  permissionsVersion: string;
  /** The portal application the role's permissions are for. */
  permissionPortal: string | null;
  /** Every permission this role may hold (those that work in its portal). */
  applicable: string[];
  /** Stored permissions that take effect nowhere for this role. */
  ineffective: string[];
  sensitive: string[];
  /** The platform's default permissions for this role ("Restore defaults"). */
  defaults: string[];
  /** False for the protected Super Admin role, a role you hold, or a portal no permission applies to. */
  manageable: boolean;
  reason: string | null;
}

export interface RoleHistoryEntry {
  id: number;
  action: string;
  description: string;
  actor: string | null;
  at: string | null;
  added: string[];
  removed: string[];
}

export const rolesApi = {
  list: () => http.get<ApiRoleInfo[]>("/api/roles"),

  get: (idOrSlug: string | number) => http.get<ApiRoleInfo>(`/api/roles/${idOrSlug}`),

  catalogue: () => http.get<PermissionCatalogue>("/api/permissions/catalogue"),

  history: (slug: string) => http.get<RoleHistoryEntry[]>(`/api/roles/${slug}/history`),

  /**
   * Replaces the role's permissions. `version` is the list the edit started from (409 permissions_changed if
   * someone changed it meanwhile); `confirm` acknowledges sensitive additions (409 confirmation_required).
   */
  save: (slug: string, permissions: string[], version: string, confirm = false) =>
    http.put<ApiRoleInfo>(`/api/roles/${slug}/permissions`, { permissions, version, confirm }),

  grant: (slug: string, permission: string, confirm = false) =>
    http.post<ApiRoleInfo>(`/api/roles/${slug}/permissions/${encodeURIComponent(permission)}`, {
      confirm,
    }),

  revoke: (slug: string, permission: string) =>
    http.delete<ApiRoleInfo>(`/api/roles/${slug}/permissions/${encodeURIComponent(permission)}`),
};
