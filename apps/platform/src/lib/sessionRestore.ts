/**
 * Stage 1.3.5: restoring the portal display copy from the API session.
 *
 * The API session lives in an HttpOnly cookie that every tab of the browser shares, but the display copy
 * of a session without "remember me" lives in sessionStorage, which is per tab. A portal opened in a new
 * tab (or after the copy was lost) used to send a signed-in user to /login. The guards now ask the API
 * first — one GET /api/auth/me — and open the portal only for the account the API returns.
 *
 * Nothing here authorizes anything: the copy only decides what to render, and the API checks the session,
 * role, application access and permissions on every request.
 */

import type { ApiUser } from "@/api/auth";
import { authApi } from "@/api/auth";
import { ApiError, hasCsrfCookie } from "@/api/client";
import { signOutSettled } from "./apiSession";
import { adoptSession, currentRole, type AnyRole } from "./portalAuth";

export interface SessionCheck {
  /** The signed-in account, when the API answered. */
  user: ApiUser | null;
  /** The portal it opens (already adopted as the local copy), or null. */
  role: AnyRole | null;
  /** The API refused the session (401): it ended, expired or was revoked. */
  unauthorized: boolean;
}

let inFlight: Promise<SessionCheck> | null = null;

/**
 * One GET /api/auth/me shared by everything that asks at the same moment (the root session sync and the
 * portal guard mount together). The answer is adopted as the local copy before the promise resolves.
 */
export function checkSession(): Promise<SessionCheck> {
  if (inFlight) return inFlight;
  inFlight = authApi
    .me()
    .then((user): SessionCheck => {
      const role = adoptSession(user, Boolean(user.session?.remember));
      return { user, role, unauthorized: false };
    })
    .catch((e: unknown): SessionCheck => ({
      user: null,
      role: null,
      unauthorized: e instanceof ApiError && e.status === 401,
    }))
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

/** Whether this tab should ask the API before deciding: no local copy, but the browser may hold a session. */
export function mayHaveApiSession(): boolean {
  return typeof window !== "undefined" && hasCsrfCookie();
}

/**
 * Called by a portal guard before it decides. With a local copy, or with no sign of an API session, it
 * returns at once (the previous behaviour). Otherwise it asks the API once and adopts its answer, so the
 * guard then opens the right portal — or sends the visitor to /login when the API says there's no session.
 */
export async function restoreSession(): Promise<void> {
  await signOutSettled(); // never restore a session that is being ended
  if (currentRole() || !mayHaveApiSession()) return;
  await checkSession();
}
