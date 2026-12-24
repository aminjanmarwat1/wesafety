/**
 * Affiliate Partner session. Sign-in happens through the shared `/login`
 * (POST /api/auth/login, see `portalAuth.ts`); the API keeps the real session in an
 * HttpOnly cookie and this module keeps a display copy for the portal's guard and UI.
 */

import type { ApiUser } from "@/api/auth";
import { endApiSession } from "./apiSession";
import { setPasswordChangeRequired } from "./passwordChange";
import { notifySessionChanged } from "./sessionEvents";

const AFFILIATE_SESSION_KEY = "tst.affiliate.session";

export interface AffiliateSession {
  email: string;
  name: string;
  /** Referral code, also used in the partner's referral link. */
  partnerId: string;
  tier: string;
  signedInAt: string;
}

/** Neutral fallbacks for fields an older stored copy may not have (never another partner's code). */
export const DEFAULT_AFFILIATE: AffiliateSession = {
  email: "",
  name: "Partner",
  partnerId: "",
  tier: "",
  signedInAt: new Date(0).toISOString(),
};

/** "Remember me" keeps the copy across browser restarts; otherwise it ends with the tab. */
function sessionStore(rememberMe: boolean): Storage | null {
  if (typeof window === "undefined") return null;
  return rememberMe ? window.localStorage : window.sessionStorage;
}

export function startAffiliateSession(user: ApiUser, rememberMe: boolean): AffiliateSession {
  const session: AffiliateSession = {
    email: user.email,
    name: user.name,
    partnerId: user.profile.affiliate?.partnerCode ?? DEFAULT_AFFILIATE.partnerId,
    tier: user.profile.affiliate?.tier ?? DEFAULT_AFFILIATE.tier,
    signedInAt: user.session?.signedInAt ?? new Date().toISOString(),
  };
  try {
    sessionStore(rememberMe)?.setItem(AFFILIATE_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Storage can be unavailable (private mode) — the cookie session still works.
  }
  notifySessionChanged();
  return session;
}

export function getAffiliateSession(): AffiliateSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw =
      window.sessionStorage.getItem(AFFILIATE_SESSION_KEY) ??
      window.localStorage.getItem(AFFILIATE_SESSION_KEY);
    return raw ? { ...DEFAULT_AFFILIATE, ...(JSON.parse(raw) as Partial<AffiliateSession>) } : null;
  } catch {
    return null;
  }
}

/** Forgets the local copy only. */
export function clearAffiliateSession() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(AFFILIATE_SESSION_KEY);
    window.localStorage.removeItem(AFFILIATE_SESSION_KEY);
  } catch {
    // Nothing to clear if storage is unavailable.
  }
  notifySessionChanged();
}

/**
 * Forgets the local copy and ends the API session (Stage 1.3.5: awaited, so the portal can tell the user
 * when the server couldn't confirm it). Resolves `false` in that case.
 */
export function signOutAffiliate(): Promise<boolean> {
  clearAffiliateSession();
  setPasswordChangeRequired(false);
  return endApiSession();
}
