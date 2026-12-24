/**
 * The shared sign-in (`/login`) for every role, plus the client-side route guards.
 * Sign-in is ONE request, POST /api/auth/login {entry: "common"} (Phase 1.3.1): the API decides
 * the portal from the account's role (data-driven, `user.portal`) and this module only opens it.
 * The guards here only decide what to render — the API checks the session, role and permissions
 * on every request.
 */

import type { ApiPortal, ApiRole, ApiUser } from "@/api/auth";
import { authApi } from "@/api/auth";
import { ApiError } from "@/api/client";
import { accountApi } from "@/api/settings";
import { canOpenAdminPath } from "@/config/adminNavigation";
import {
  readAdminStartPage,
  rememberAdminStartPage,
  type AdminPreferences,
} from "@/services/adminSettingsApi";
import { clearAdminSession, getAdminSession, startAdminSession } from "./adminAuth";
import {
  CHANGE_PASSWORD_PATH,
  isPasswordChangeRequired,
  setPasswordChangeRequired,
} from "./passwordChange";
import { clearAffiliateSession, getAffiliateSession, startAffiliateSession } from "./affiliateAuth";
import { currentCan } from "./permissions";
import {
  clearSuperAdminSession,
  getSuperAdminSession,
  startSuperAdminSession,
} from "./superAdminAuth";
import {
  clearSalesAgentSession,
  getSalesAgentSession,
  startSalesAgentSession,
} from "./salesAgentAuth";
import { clearStudentSession, getStudentSession, startStudentSession } from "./studentAuth";

export type PortalRole = "admin" | "affiliate" | "salesAgent" | "student";
export type AnyRole = PortalRole | "superAdmin";

export const ROLE_LABEL: Record<AnyRole, string> = {
  superAdmin: "Super Admin",
  admin: "Admin / Manager",
  affiliate: "Affiliate Partner",
  salesAgent: "Sales Agent",
  student: "Learner",
};

/** The API's portal key → this app's portal name. */
const PORTAL_KEY: Record<ApiPortal, AnyRole> = {
  super_admin: "superAdmin",
  admin: "admin",
  sales_agent: "salesAgent",
  affiliate: "affiliate",
  student: "student",
};

/**
 * The portal a signed-in account opens. The API decides it from the role's data and sends it as
 * `user.portal` (Support, Finance and Marketing → "admin"; `null` → no portal). Given only a role
 * slug, or a response from an older API without `portal`, the previous slug mapping is used.
 */
export function portalOf(account: ApiRole | ApiUser): AnyRole | null {
  if (typeof account !== "string") {
    if (account.portal !== undefined) return account.portal ? PORTAL_KEY[account.portal] : null;
    return portalOfRole(account.role);
  }
  return portalOfRole(account);
}

/** Older slug mapping, kept for API responses without `portal`. */
function portalOfRole(role: ApiRole): AnyRole | null {
  switch (role) {
    case "super_admin":
      return "superAdmin";
    case "admin":
      return "admin";
    case "affiliate":
      return "affiliate";
    case "sales_agent":
      return "salesAgent";
    case "student":
      return "student";
    default:
      return null;
  }
}

/** Where each role lands after signing in (Admin follows its own landing-page setting). */
export function homeOf(role: AnyRole): string {
  switch (role) {
    case "superAdmin":
      return "/dashboard";
    case "admin": {
      // The start page is stored per browser, so it may be a module this role can't open
      // (e.g. chosen by another account): then the dashboard, which every Admin-portal role can.
      const start = readAdminStartPage();
      return canOpenAdminPath(start, currentCan()) ? start : "/admin/dashboard";
    }
    case "affiliate":
      return "/affiliate/dashboard";
    case "salesAgent":
      return "/sales-agent/dashboard";
    case "student":
      return "/student/dashboard";
  }
}

const CLEAR: Record<AnyRole, () => void> = {
  superAdmin: clearSuperAdminSession,
  admin: clearAdminSession,
  affiliate: clearAffiliateSession,
  salesAgent: clearSalesAgentSession,
  student: clearStudentSession,
};

const START: Record<AnyRole, (user: ApiUser, remember: boolean) => { name: string }> = {
  superAdmin: startSuperAdminSession,
  admin: startAdminSession,
  affiliate: startAffiliateSession,
  salesAgent: startSalesAgentSession,
  student: startStudentSession,
};

/** Forgets every portal's local copy (the API session is gone or changed hands). */
export function clearAllSessions() {
  for (const clear of Object.values(CLEAR)) clear();
  setPasswordChangeRequired(false);
}

/** Keeps the local copy in step with the user the API says is signed in. */
export function adoptSession(user: ApiUser, remember: boolean): AnyRole | null {
  const role = portalOf(user);
  for (const r of Object.keys(CLEAR) as AnyRole[]) if (r !== role) CLEAR[r]();
  if (role) START[role](user, remember);
  setPasswordChangeRequired(Boolean(role) && user.mustChangePassword, remember);
  return role;
}

/** Where a signed-in user goes next: /change-password first if a new password is required. */
export function nextStop(role: AnyRole): string {
  return isPasswordChangeRequired() ? CHANGE_PASSWORD_PATH : homeOf(role);
}

export type PortalAuthResult =
  | {
      success: true;
      role: AnyRole;
      name: string;
      /** The account's role name from the API, e.g. "Finance" (several roles share the Admin portal). */
      roleName: string;
      home: string;
      mustChangePassword: boolean;
    }
  | { success: false; message: string; code?: string | null };

/**
 * Signs in with ONE request (POST /api/auth/login {entry: "common"}) and opens the portal the API
 * returns for the account's role — the Super Admin included, so there is no second attempt against
 * another endpoint (a wrong password is counted once). Password, throttling, account status and
 * two-factor checks all happen on the server.
 */
export async function signInPortal(
  email: string,
  password: string,
  options: { rememberMe?: boolean; secondFactor?: string } = {},
): Promise<PortalAuthResult> {
  try {
    const { user } = await authApi.login(
      email.trim(),
      password,
      Boolean(options.rememberMe),
      options.secondFactor ?? "",
      "common",
    );
    const role = adoptSession(user, Boolean(options.rememberMe));
    if (!role) {
      // Shouldn't happen (the API refuses accounts without a portal), but never open one.
      clearAllSessions();
      void authApi.logout().catch(() => {});
      return {
        success: false,
        code: "no_portal",
        message: "This account doesn't have access to a portal yet. Contact your administrator.",
      };
    }
    if (role === "admin" && !user.mustChangePassword) {
      // The Admin's start page is an account preference on the server.
      try {
        const prefs = await accountApi.preferences<AdminPreferences>();
        rememberAdminStartPage(prefs.preferences.general.landingPage);
      } catch {
        // Not critical: the previous (or default) start page is used.
      }
    }
    return {
      success: true,
      role,
      name: user.name,
      roleName: user.roleName,
      home: nextStop(role),
      mustChangePassword: user.mustChangePassword,
    };
  } catch (e) {
    const first = e instanceof ApiError ? e.firstField : null;
    return {
      success: false,
      code: e instanceof ApiError ? e.code : null,
      message:
        first?.[1] ??
        (e instanceof ApiError ? e.message : "Something went wrong. Please try again."),
    };
  }
}

/** The role currently signed in through the shared login, if any. */
export function currentPortalRole(): PortalRole | null {
  if (getAdminSession()) return "admin";
  if (getAffiliateSession()) return "affiliate";
  if (getSalesAgentSession()) return "salesAgent";
  if (getStudentSession()) return "student";
  return null;
}

/** Any signed-in role, Super Admin included. */
export function currentRole(): AnyRole | null {
  return currentPortalRole() ?? (getSuperAdminSession() ? "superAdmin" : null);
}

/** Cache partition only; the display copy never authorizes an API operation. */
export function sessionCacheKey(): string {
  const session =
    getAdminSession() ??
    getAffiliateSession() ??
    getSalesAgentSession() ??
    getStudentSession() ??
    getSuperAdminSession();
  return session ? `${currentRole()}:${session.email}:${session.signedInAt}` : "anonymous";
}

export function isSignedInAs(role: AnyRole): boolean {
  switch (role) {
    case "superAdmin":
      return getSuperAdminSession() !== null;
    case "admin":
      return getAdminSession() !== null;
    case "affiliate":
      return getAffiliateSession() !== null;
    case "salesAgent":
      return getSalesAgentSession() !== null;
    case "student":
      return getStudentSession() !== null;
  }
}

/**
 * Where to send someone who can't open a portal: a user who must set a new password goes
 * to /change-password; a signed-in user of another role back to their own dashboard;
 * anyone else to the shared `/login`. Never to the private Super Admin sign-in, so its
 * address isn't revealed by a redirect.
 */
export function deniedRedirect(required: AnyRole): { to: string; denied: boolean } {
  const own = currentRole();
  if (own && isPasswordChangeRequired()) return { to: CHANGE_PASSWORD_PATH, denied: false };
  if (own && own !== required) return { to: homeOf(own), denied: true };
  return { to: "/login", denied: false };
}
