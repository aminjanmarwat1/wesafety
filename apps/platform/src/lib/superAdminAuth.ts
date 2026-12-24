/**
 * Super Admin authentication. Sign-in uses the one sign-in request, POST /api/auth/login with
 * entry "admin" (the private `/admin` page; Phase 1.3.1) — the same endpoint, password check,
 * throttling and two-factor verification as the shared `/login`. The API sets an HttpOnly session
 * cookie; this module only keeps a small display copy of who is signed in (name, email) so the
 * client-side guard can render without a round trip. The API checks the real session on every request.
 */

import type { ApiUser } from "@/api/auth";
import { authApi } from "@/api/auth";
import { ApiError } from "@/api/client";
import { endApiSession } from "./apiSession";
import { setPasswordChangeRequired } from "./passwordChange";
import { notifySessionChanged } from "./sessionEvents";

const SUPER_ADMIN_SESSION_KEY = "tst.superAdmin.session";

export interface SuperAdminSession {
  email: string;
  name: string;
  signedInAt: string;
}

export type SuperAdminAuthResult =
  | { success: true; session: SuperAdminSession; mustChangePassword: boolean }
  | { success: false; message: string; code?: string | null };

function storage(rememberMe: boolean): Storage | null {
  if (typeof window === "undefined") return null;
  return rememberMe ? window.localStorage : window.sessionStorage;
}

export function startSuperAdminSession(user: ApiUser, rememberMe: boolean): SuperAdminSession {
  const session: SuperAdminSession = {
    email: user.email,
    name: user.name,
    signedInAt: user.session?.signedInAt ?? new Date().toISOString(),
  };
  try {
    storage(rememberMe)?.setItem(SUPER_ADMIN_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Storage can be unavailable (private mode) — the cookie session still works.
  }
  notifySessionChanged();
  return session;
}

export async function signInSuperAdmin(
  email: string,
  password: string,
  options: { rememberMe?: boolean; secondFactor?: string } = {},
): Promise<SuperAdminAuthResult> {
  try {
    const remember = Boolean(options.rememberMe);
    const { user } = await authApi.login(
      email.trim(),
      password,
      remember,
      options.secondFactor ?? "",
      "admin",
    );
    // The API only lets this page open the Super Admin portal; anything else is never shown here.
    if (user.portal !== undefined && user.portal !== "super_admin") {
      void authApi.logout().catch(() => {});
      return {
        success: false,
        code: "wrong_portal",
        message: "This sign-in is for the Super Admin only. Use the main sign-in page.",
      };
    }
    setPasswordChangeRequired(user.mustChangePassword, remember);
    return {
      success: true,
      session: startSuperAdminSession(user, remember),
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

/**
 * The Super Admin's home is the WeSafety Central Platform shell at /dashboard. It is NOT a route of this
 * React app: the unified server (apps/website/local-server.cjs) serves it to a verified Super Admin session.
 * Reaching it therefore needs a real page load; a client-side route change would render this app's own
 * (old TST) /dashboard instead. A guard stops a reload loop when this app is opened without that server.
 */
const REDIRECT_MARK = "tst.centralDashboard.redirectedAt";
export function openCentralDashboard(replace = false): boolean {
  if (typeof window === "undefined") return false;
  try {
    const last = Number(window.sessionStorage.getItem(REDIRECT_MARK) ?? 0);
    if (Date.now() - last < 5000) return false; // just tried: the shell isn't being served here
    window.sessionStorage.setItem(REDIRECT_MARK, String(Date.now()));
  } catch {
    // Storage unavailable: proceed (no guard).
  }
  if (replace) window.location.replace("/dashboard");
  else window.location.assign("/dashboard");
  return true;
}

export function getSuperAdminSession(): SuperAdminSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw =
      window.sessionStorage.getItem(SUPER_ADMIN_SESSION_KEY) ??
      window.localStorage.getItem(SUPER_ADMIN_SESSION_KEY);
    return raw ? (JSON.parse(raw) as SuperAdminSession) : null;
  } catch {
    return null;
  }
}

/** Name and email of the signed-in Super Admin, for the header and sidebar. */
export function superAdminIdentity(fallback: { name: string; email: string }) {
  const s = getSuperAdminSession();
  return s?.name ? { name: s.name, email: s.email } : fallback;
}

/** Forgets the local copy only (the API session is already gone or belongs to someone else). */
export function clearSuperAdminSession() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(SUPER_ADMIN_SESSION_KEY);
    window.localStorage.removeItem(SUPER_ADMIN_SESSION_KEY);
  } catch {
    // Nothing to clear if storage is unavailable.
  }
  notifySessionChanged();
}

/**
 * Forgets the local copy and ends the API session (Stage 1.3.5: awaited, so the portal can tell the user
 * when the server couldn't confirm it). Resolves `false` in that case.
 */
export function signOutSuperAdmin(): Promise<boolean> {
  clearSuperAdminSession();
  setPasswordChangeRequired(false);
  return endApiSession();
}
