/**
 * Student / Learner session. Sign-in happens through the shared `/login`
 * (POST /api/auth/login, see `portalAuth.ts`) and sign-up through POST /api/auth/register;
 * the API keeps the real session in an HttpOnly cookie and this module keeps a display
 * copy for the portal's guard and UI.
 */

import type { ApiUser } from "@/api/auth";
import { endApiSession } from "./apiSession";
import { setPasswordChangeRequired } from "./passwordChange";
import { notifySessionChanged } from "./sessionEvents";
import { ApiError, http } from "@/api/client";
import { referralsApi } from "@/api/referrals";

const STUDENT_SESSION_KEY = "tst.student.session";

export interface StudentSession {
  email: string;
  name: string;
  /** Learner number shown on enrolments and certificates. */
  studentId: string;
  city: string;
  signedInAt: string;
}

/** Neutral fallbacks for fields an account (or an older stored copy) may not have — never another learner's number. */
const DEFAULT_STUDENT: StudentSession = {
  email: "",
  name: "Learner",
  studentId: "",
  city: "",
  signedInAt: new Date(0).toISOString(),
};

export type StudentAuthResult =
  | { success: true; session: StudentSession }
  | {
      success: false;
      message: string;
      /** API error code, e.g. "registration_closed". */ code?: string | null;
    };

/** "Remember me" keeps the copy across browser restarts; otherwise it ends with the tab. */
function sessionStore(rememberMe: boolean): Storage | null {
  if (typeof window === "undefined") return null;
  return rememberMe ? window.localStorage : window.sessionStorage;
}

export function startStudentSession(user: ApiUser, rememberMe: boolean): StudentSession {
  const session: StudentSession = {
    email: user.email,
    name: user.name,
    studentId: user.profile.student?.studentCode ?? DEFAULT_STUDENT.studentId,
    city: user.profile.student?.city ?? user.profile.city ?? "",
    signedInAt: user.session?.signedInAt ?? new Date().toISOString(),
  };
  try {
    sessionStore(rememberMe)?.setItem(STUDENT_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Storage can be unavailable (private mode) — the cookie session still works.
  }
  notifySessionChanged();
  return session;
}

export function getStudentSession(): StudentSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw =
      window.sessionStorage.getItem(STUDENT_SESSION_KEY) ??
      window.localStorage.getItem(STUDENT_SESSION_KEY);
    return raw ? { ...DEFAULT_STUDENT, ...(JSON.parse(raw) as Partial<StudentSession>) } : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Registration and referral codes
// ---------------------------------------------------------------------------

export interface StudentRegistration {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  password: string;
  referralCode: string | null;
}

export interface ReferralInfo {
  code: string;
  referrer: "member" | "affiliate";
}

/**
 * Learner-to-learner codes belong to the Loyalty program, which hasn't moved to the API yet,
 * so they're still recognised here. Affiliate codes (partner codes and link codes such as
 * AFF-ABC123) are checked by the API, which also decides the attribution at sign-up.
 */
const MEMBER_REFERRAL_CODES = new Set(["AMIN2026"]);
const REFERRAL_KEY = "tst.student.referral";
const REFERRAL_CODE = /^[A-Z0-9][A-Z0-9-]{2,39}$/;

export async function lookupReferralCode(code: string): Promise<ReferralInfo | null> {
  const normalized = code.trim().toUpperCase();
  if (!REFERRAL_CODE.test(normalized)) return null;
  if (MEMBER_REFERRAL_CODES.has(normalized)) return { code: normalized, referrer: "member" };
  try {
    const result = await referralsApi.lookup(normalized);
    return result.valid ? { code: result.code ?? normalized, referrer: "affiliate" } : null;
  } catch {
    return null;
  }
}

/** Keep a code from a referral link (?ref=…) for the rest of the visit. */
export function rememberReferralCode(code: string | null) {
  if (typeof window === "undefined") return;
  try {
    if (code) window.sessionStorage.setItem(REFERRAL_KEY, code);
    else window.sessionStorage.removeItem(REFERRAL_KEY);
  } catch {
    // Storage unavailable: the code still applies on this page.
  }
}

export function getRememberedReferralCode(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(REFERRAL_KEY);
  } catch {
    return null;
  }
}

/** Creates the learner account (POST /api/auth/register) and signs it in. */
export async function registerStudent(input: StudentRegistration): Promise<StudentAuthResult> {
  try {
    const { user } = await http.post<{ user: ApiUser }>("/api/auth/register", {
      firstName: input.firstName.trim(),
      lastName: input.lastName.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone.trim(),
      password: input.password,
      referralCode: input.referralCode,
    });
    rememberReferralCode(null);
    return { success: true, session: startStudentSession(user, false) };
  } catch (e) {
    const first = e instanceof ApiError ? e.firstField : null;
    return {
      success: false,
      message:
        first?.[1] ??
        (e instanceof ApiError ? e.message : "Something went wrong. Please try again."),
      code: e instanceof ApiError ? e.code : null,
    };
  }
}

/** Forgets the local copy only. */
export function clearStudentSession() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(STUDENT_SESSION_KEY);
    window.localStorage.removeItem(STUDENT_SESSION_KEY);
  } catch {
    // Nothing to clear if storage is unavailable.
  }
  notifySessionChanged();
}

/**
 * Forgets the local copy and ends the API session (Stage 1.3.5: awaited, so the portal can tell the user
 * when the server couldn't confirm it). Resolves `false` in that case.
 */
export function signOutStudent(): Promise<boolean> {
  clearStudentSession();
  setPasswordChangeRequired(false);
  return endApiSession();
}
