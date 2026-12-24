/**
 * Stage 1.3.5: ending the API session, shared by every portal's sign-out.
 *
 * The local display copy is cleared first (the portal closes at once); this then asks the API to end
 * the session (POST /api/auth/logout) and reports whether it was confirmed. Kept free of portal
 * imports so each portal's session module can use it.
 */

import { api, ApiError, forgetCsrfCookie } from "@/api/client";

let ending: Promise<boolean> | null = null;

/**
 * Ends the API session. Resolves `true` when the API confirmed it (or the session was already gone),
 * `false` when it couldn't be reached or refused (then the readable CSRF cookie is removed so this
 * browser won't restore the session; the caller tells the user).
 */
export function endApiSession(timeoutMs = 8_000): Promise<boolean> {
  if (ending) return ending;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  ending = api<null>("POST", "/api/auth/logout", { body: {}, signal: controller.signal })
    .then(() => true)
    .catch((e: unknown) => {
      if (e instanceof ApiError && e.status === 401) return true; // already signed out on the server
      forgetCsrfCookie();
      return false;
    })
    .finally(() => {
      clearTimeout(timer);
      ending = null;
    });
  return ending;
}

/** Resolves once a sign-out in progress has finished (at once when there is none). */
export async function signOutSettled(): Promise<void> {
  if (ending) await ending;
}

/** The message a portal shows when the API couldn't confirm the sign-out. */
export const SIGN_OUT_UNCONFIRMED =
  "You're signed out on this device, but the server couldn't confirm it. The session ends on its own when it expires.";
