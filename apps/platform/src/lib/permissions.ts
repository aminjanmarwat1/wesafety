/**
 * What the signed-in user may do — for showing or hiding menus, pages and buttons only. The Core PHP
 * API checks every permission on every request; hiding a button is never the protection.
 *
 * Stage 1.3.4: the permissions are the API's (GET /api/auth/me, refreshed on page load, after a 403
 * for a missing permission and when the tab regains focus); none are defined in the browser.
 */

import { getAdminSession } from "./adminAuth";
import { getSalesAgentSession } from "./salesAgentAuth";
import { getSuperAdminSession } from "./superAdminAuth";

/** Returns a checker for the current user: Super Admin can do everything. */
export function currentCan(): (permission: string) => boolean {
  if (getSuperAdminSession()) return () => true;
  const admin = getAdminSession();
  if (admin) {
    const granted = new Set(admin.permissions ?? []);
    return (permission) => granted.has(permission);
  }
  const agent = getSalesAgentSession();
  if (agent) {
    // A copy stored before Stage 1.3.4 has no list yet: show everything until /me fills it in
    // (moments later); the API still refuses what the role may not do.
    if (!agent.permissions) return () => true;
    const granted = new Set(agent.permissions);
    return (permission) => granted.has(permission);
  }
  return () => false;
}
