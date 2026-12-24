/**
 * "The signed-in user's local session copy changed" (Stage 1.3.4). Fired when a portal session is
 * started, refreshed from GET /api/auth/me or cleared, so permission-based menus, buttons and page
 * guards re-read it right away. Display only: the API checks every permission on every request.
 */

const EVENT = "tst:session-changed";

export function notifySessionChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}

export function onSessionChanged(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
