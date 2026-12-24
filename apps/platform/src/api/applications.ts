/**
 * Super Admin → application access (Stage 1.3.3), backed by the Core PHP API. The API decides every
 * value shown here (deny by default); the UI only displays it and sends the Super Admin's changes.
 */

import { http } from "./client";

export type ApplicationStatus = "active" | "inactive" | "not_ready";

/** One application as resolved for one user. */
export interface UserApplicationEntry {
  slug: string;
  name: string;
  path: string | null;
  status: ApplicationStatus;
  portal: string | null;
  access: boolean;
  /** Why it is open: super_admin | role (a role default) | granted (individually). */
  source: "super_admin" | "role" | "granted" | null;
  /** Why it is closed: not_ready | inactive | role (roles can't use it) | revoked | not_granted. */
  reason: "not_ready" | "inactive" | "role" | "revoked" | "not_granted" | null;
  override: "grant" | "revoke" | null;
}

export interface UserApplications {
  user: { id: string; name: string; email: string; roleName: string; status: string };
  manageable: boolean;
  reason: string | null;
  /** The application behind the user's portal (revoking it closes all access). */
  portalApplication: string | null;
  applications: UserApplicationEntry[];
}

export interface ApplicationCatalogueEntry {
  slug: string;
  name: string;
  description: string | null;
  portal: string | null;
  path: string | null;
  status: ApplicationStatus;
  defaultRoles: string[];
  grants: number;
  revokes: number;
}

export interface ApplicationUserHit {
  id: string;
  name: string;
  email: string;
  roleName: string;
  status: string;
  protected: boolean;
}

export type ApplicationAccessChange = "grant" | "revoke" | "default";

export const applicationsApi = {
  catalogue: () => http.get<ApplicationCatalogueEntry[]>("/api/applications"),

  searchUsers: (q: string) => http.get<ApplicationUserHit[]>("/api/applications/users", { q }),

  forUser: (id: string) =>
    http.get<UserApplications>(`/api/users/${encodeURIComponent(id)}/applications`),

  /** `confirm` is required by the API when revoking the application behind the user's portal. */
  set: (id: string, app: string, access: ApplicationAccessChange, confirm: boolean) =>
    http.put<UserApplications>(
      `/api/users/${encodeURIComponent(id)}/applications/${encodeURIComponent(app)}`,
      { access, confirm },
    ),
};
