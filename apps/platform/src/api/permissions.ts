import { http } from "./client";

export interface ApiPermission {
  id: number;
  module: string;
  action: string;
  /** e.g. "orders.view" */
  name: string;
  description: string | null;
}

export const permissionsApi = {
  list: () => http.get<ApiPermission[]>("/api/permissions"),
};

/** UI visibility only — the API makes the real decision on every request. */
export function can(permissions: readonly string[] | undefined, permission: string) {
  return Boolean(permissions?.includes(permission));
}
