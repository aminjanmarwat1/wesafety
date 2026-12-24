/**
 * Admin / Manager session. Sign-in happens through the shared `/login`
 * (POST /api/auth/login, see `portalAuth.ts`); the API keeps the real session in an
 * HttpOnly cookie and this module keeps a display copy for the portal's guard and UI.
 */

import type { ApiUser } from "@/api/auth";
import { endApiSession } from "./apiSession";
import { setPasswordChangeRequired } from "./passwordChange";
import { notifySessionChanged } from "./sessionEvents";

const ADMIN_SESSION_KEY = "tst.admin.session";

export interface AdminSession {
  email: string;
  name: string;
  signedInAt: string;
  /** From the API, refreshed on every page load (GET /api/auth/me). UI visibility only. */
  permissions?: string[];
}

/** "Remember me" keeps the copy across browser restarts; otherwise it ends with the tab. */
function sessionStore(rememberMe: boolean): Storage | null {
  if (typeof window === "undefined") return null;
  return rememberMe ? window.localStorage : window.sessionStorage;
}

export function startAdminSession(user: ApiUser, rememberMe: boolean): AdminSession {
  const session: AdminSession = {
    email: user.email,
    name: user.name,
    signedInAt: user.session?.signedInAt ?? new Date().toISOString(),
    permissions: user.permissions,
  };
  try {
    sessionStore(rememberMe)?.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Storage can be unavailable (private mode) — the cookie session still works.
  }
  notifySessionChanged();
  return session;
}

export function getAdminSession(): AdminSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw =
      window.sessionStorage.getItem(ADMIN_SESSION_KEY) ??
      window.localStorage.getItem(ADMIN_SESSION_KEY);
    return raw ? (JSON.parse(raw) as AdminSession) : null;
  } catch {
    return null;
  }
}

/** Forgets the local copy only. */
export function clearAdminSession() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
    window.localStorage.removeItem(ADMIN_SESSION_KEY);
  } catch {
    // Nothing to clear if storage is unavailable.
  }
  notifySessionChanged();
}

/**
 * Forgets the local copy and ends the API session (Stage 1.3.5: awaited, so the portal can tell the user
 * when the server couldn't confirm it). Resolves `false` in that case.
 */
export function signOutAdmin(): Promise<boolean> {
  clearAdminSession();
  setPasswordChangeRequired(false);
  return endApiSession();
}
