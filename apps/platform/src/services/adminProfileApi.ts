/**
 * The signed-in staff member's own profile page (Admin portal), from the real API: the account
 * profile (GET /api/account/profile), security and sessions (GET /api/account/security) and the
 * existing password change. Name, email, job title, role and department are managed by a Super
 * Admin in Team; the staff member edits their phone, city and photo. Authenticator enrollment
 * status comes from the account security API; email changes remain unavailable here.
 */
import { portalPassword } from "@/api/auth";
import { ApiError } from "@/api/client";
import {
  accountApi,
  type AccountLogin,
  type AccountSession,
  type StaffActivity,
} from "@/api/settings";
import { FieldError } from "./adminStudentsApi";

export type AdminSessionInfo = AccountSession;
export type LoginEvent = AccountLogin;
export type ProfileActivity = StaffActivity;

export interface AdminProfile {
  name: string;
  jobTitle: string;
  photo: string | null;
  email: string;
  phone: string;
  /** City (users.city). */
  location: string;
  role: string;
  department: string;
  employeeId: string;
  joinedAt: string;
  lastLoginAt: string | null;
  lastPasswordChangeAt: string;
  passwordChangeKnown: boolean;
  twoFactor: { available: boolean; enabled: boolean };
  isSuperAdmin: boolean;
  permissions: string[];
  sessions: AdminSessionInfo[];
  logins: LoginEvent[];
  activity: ProfileActivity[];
  sessionPolicy: { lifetimeHours: number; rememberDays: number; idleMinutes: number };
}

export interface ContactInput {
  phone: string;
  location: string;
}

/** Server field errors in the page's field names. */
function fieldError(e: unknown): never {
  if (e instanceof ApiError && e.firstField) {
    const [field, message] = e.firstField;
    throw new FieldError(field === "city" ? "location" : field, message);
  }
  throw e;
}

async function load(): Promise<AdminProfile> {
  const [p, s] = await Promise.all([accountApi.profile(), accountApi.security()]);
  return {
    name: p.name,
    jobTitle: p.jobTitle,
    photo: p.photo,
    email: p.email,
    phone: p.phone,
    location: p.city,
    role: p.role,
    department: p.department,
    employeeId: p.employeeCode,
    joinedAt: p.joinedAt,
    lastLoginAt: p.lastLoginAt,
    lastPasswordChangeAt: s.passwordChangedAt,
    passwordChangeKnown: s.passwordChangeKnown,
    twoFactor: s.twoFactor,
    isSuperAdmin: p.isSuperAdmin,
    permissions: p.permissions,
    sessions: s.sessions,
    logins: s.logins,
    activity: p.activity,
    sessionPolicy: s.policy,
  };
}

export const adminProfileApi = {
  get: load,

  /** Phone and city — the only contact details staff change themselves. */
  async updateContact(input: ContactInput) {
    try {
      await accountApi.updateProfile({ phone: input.phone.trim(), city: input.location.trim() });
    } catch (e) {
      fieldError(e);
    }
    return load();
  },

  /** A data URL, or null to remove the photo. */
  async setPhoto(photo: string | null) {
    await accountApi.setPhoto(photo);
    return load();
  },

  /** Changes the real password (POST /api/auth/change-password); other sessions are signed out. */
  async changePassword(input: { current: string; next: string; confirm: string }) {
    await portalPassword.change(input, (f, m) => new FieldError(f, m));
    return load();
  },

  async revokeSession(id: string) {
    await accountApi.revokeSessions([id]);
    return load();
  },

  /** @returns how many sessions were signed out */
  async revokeOtherSessions() {
    const r = await accountApi.revokeSessions("others");
    return r.revoked;
  },
};
