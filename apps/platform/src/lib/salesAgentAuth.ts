/**
 * Sales Agent session. Sign-in happens through the shared `/login`
 * (POST /api/auth/login, see `portalAuth.ts`); the API keeps the real session in an
 * HttpOnly cookie and this module keeps a display copy for the portal's guard and UI.
 */

import type { ApiUser } from "@/api/auth";
import { endApiSession } from "./apiSession";
import { setPasswordChangeRequired } from "./passwordChange";
import { notifySessionChanged } from "./sessionEvents";

const SALES_AGENT_SESSION_KEY = "tst.salesAgent.session";

export interface SalesAgentSession {
  email: string;
  name: string;
  /** Agent code shown on orders and commission statements. */
  agentId: string;
  region: string;
  signedInAt: string;
  /** From the API, refreshed from GET /api/auth/me (Stage 1.3.4). UI visibility only. */
  permissions?: string[];
}

/** Neutral fallbacks for fields an account (or an older stored copy) may not have. */
const DEFAULT_SALES_AGENT: SalesAgentSession = {
  email: "",
  name: "Sales Agent",
  agentId: "",
  region: "",
  signedInAt: new Date(0).toISOString(),
};

/** "Remember me" keeps the copy across browser restarts; otherwise it ends with the tab. */
function sessionStore(rememberMe: boolean): Storage | null {
  if (typeof window === "undefined") return null;
  return rememberMe ? window.localStorage : window.sessionStorage;
}

export function startSalesAgentSession(user: ApiUser, rememberMe: boolean): SalesAgentSession {
  const session: SalesAgentSession = {
    email: user.email,
    name: user.name,
    agentId: user.profile.employeeCode ?? DEFAULT_SALES_AGENT.agentId,
    region: user.profile.city ?? DEFAULT_SALES_AGENT.region,
    signedInAt: user.session?.signedInAt ?? new Date().toISOString(),
    permissions: user.permissions,
  };
  try {
    sessionStore(rememberMe)?.setItem(SALES_AGENT_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Storage can be unavailable (private mode) — the cookie session still works.
  }
  notifySessionChanged();
  return session;
}

export function getSalesAgentSession(): SalesAgentSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw =
      window.sessionStorage.getItem(SALES_AGENT_SESSION_KEY) ??
      window.localStorage.getItem(SALES_AGENT_SESSION_KEY);
    return raw
      ? { ...DEFAULT_SALES_AGENT, ...(JSON.parse(raw) as Partial<SalesAgentSession>) }
      : null;
  } catch {
    return null;
  }
}

/** Forgets the local copy only. */
export function clearSalesAgentSession() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(SALES_AGENT_SESSION_KEY);
    window.localStorage.removeItem(SALES_AGENT_SESSION_KEY);
  } catch {
    // Nothing to clear if storage is unavailable.
  }
  notifySessionChanged();
}

/**
 * Forgets the local copy and ends the API session (Stage 1.3.5: awaited, so the portal can tell the user
 * when the server couldn't confirm it). Resolves `false` in that case.
 */
export function signOutSalesAgent(): Promise<boolean> {
  clearSalesAgentSession();
  setPasswordChangeRequired(false);
  return endApiSession();
}
