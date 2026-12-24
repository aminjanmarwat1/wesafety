/**
 * Account settings — the signed-in user's own security, sessions, preferences and (staff) profile,
 * plus the platform values staff Settings pages show (the Super Admin edits some of them —
 * PlatformSettingsService). Core PHP API (AccountService);
 * the account always comes from the session. The password is changed through `authApi` and
 * notification preferences through `notificationsApi`.
 */
import { http } from "./client";

export interface AccountSession {
  /** Opaque reference (never the token, its hash or the database id). */
  id: string;
  device: "Computer" | "Phone";
  browser: string;
  os: string;
  kind: "desktop" | "mobile";
  remembered: boolean;
  signedInAt: string;
  lastActiveAt: string;
  expiresAt: string;
  current: boolean;
}

export interface AccountLogin {
  id: string;
  at: string;
  success: boolean;
  device: string;
  note: string;
}

export interface AccountSecurity {
  passwordChangedAt: string;
  /** False when the password hasn't been changed since the account was created. */
  passwordChangeKnown: boolean;
  mustChangePassword: boolean;
  /** Server configuration and the signed-in account's actual enrollment status. */
  twoFactor: { available: boolean; enabled: boolean };
  sessions: AccountSession[];
  logins: AccountLogin[];
  policy: { lifetimeHours: number; rememberDays: number; idleMinutes: number };
}

/** Per-portal preference sections (only the ones that change something are stored). */
export interface AccountPreferencesView<P> {
  portal: "admin" | "sales_agent" | "student" | "affiliate";
  preferences: P;
  defaults: P;
  savedAt: Partial<Record<keyof P, string | null>>;
}

export interface StaffActivity {
  id: string;
  title: string;
  detail: string;
  at: string;
  kind: "account" | "security" | "orders" | "financial" | "partners" | "content";
}

export interface StaffProfile {
  name: string;
  email: string;
  phone: string;
  city: string;
  jobTitle: string;
  role: string;
  department: string;
  employeeCode: string;
  photo: string | null;
  joinedAt: string;
  lastLoginAt: string | null;
  isSuperAdmin: boolean;
  /** The permissions your role has (from Roles & Permissions). */
  permissions: string[];
  activity: StaffActivity[];
}

export interface PlatformSettings {
  general: {
    timezone: string;
    currency: string;
    environment: string;
    learnerRegistration: boolean;
    affiliateApplications: boolean;
    emailDelivery: boolean;
    smsDelivery: boolean;
    maintenance: boolean;
  };
  security: {
    twoFactor: boolean;
    password: {
      minLength: number;
      upper: boolean;
      lower: boolean;
      number: boolean;
      symbol: boolean;
    };
    sessionHours: number;
    rememberDays: number;
    idleMinutes: number;
    maxFailedSignIns: number;
    lockoutMinutes: number;
  };
  commissions: {
    defaultRate: number;
    validationDays: number;
    adminMaxRate: number;
    adminMaxFixed: number;
    attributionDays: number;
    clickDedupeMinutes: number;
  };
  sales: {
    defaultRate: number;
    minRate: number;
    adminMaxRate: number;
    maxRate: number;
    validationDays: number;
    refundWindowDays: number;
  };
  loyalty: {
    expiryMonths: number;
    pointValuePkr: number;
    adminAdjustLimit: number;
    adminRewardLimit: number;
  };
  payouts: { minAmount: number; maxAmount: number };
  orders: { taxRate: number; adminRefundLimit: number };
  identity: PlatformIdentity;
  /** What the Super Admin may edit; null for everyone else. */
  editable: EditablePlatformSettings | null;
}

export interface PlatformIdentity {
  platformName: string;
  organizationName: string;
  supportEmail: string;
  supportPhone: string;
  supportWhatsapp: string;
  supportHours: string;
}

/** The sections a Super Admin edits (PUT /api/settings/platform). Each is saved whole. */
export interface PlatformSettingsSections {
  mfa: { requiredForStaff: boolean };
  maintenance: { enabled: boolean };
  password: {
    minLength: number;
    requireUpper: boolean;
    requireLower: boolean;
    requireNumber: boolean;
    requireSymbol: boolean;
  };
  sessions: { sessionHours: number; rememberDays: number; idleMinutes: number };
  signIn: { maxFailedAttempts: number; lockoutMinutes: number };
  registration: { learnerRegistration: boolean; affiliateApplications: boolean };
  identity: PlatformIdentity;
}
export type PlatformSettingsSection = keyof PlatformSettingsSections;

export interface EditablePlatformSettings {
  values: PlatformSettingsSections;
  /** The server configuration's values ("Restore defaults"). */
  defaults: PlatformSettingsSections;
  /** Allowed range of every number field, enforced by the server. */
  limits: Partial<Record<PlatformSettingsSection, Record<string, { min: number; max: number }>>>;
  savedAt: Partial<Record<PlatformSettingsSection, string>>;
  updatedBy: string | null;
}

/** GET /api/settings/public — for the sign-in and sign-up pages (no account needed). */
export interface PublicPlatformSettings {
  maintenance: boolean;
  platformName: string;
  organizationName: string;
  learnerRegistration: boolean;
  affiliateApplications: boolean;
  /** "Forgot password" works (email delivery is on). Says nothing about any account. */
  passwordResetAvailable: boolean;
}

export const accountApi = {
  security: () => http.get<AccountSecurity>("/api/account/security"),
  /** Signs out your own other sessions — `"others"`, or references from `security().sessions`. */
  revokeSessions: (ids: string[] | "others") =>
    http.post<{ revoked: number; security: AccountSecurity }>("/api/account/sessions/revoke", {
      ids,
    }),
  preferences: <P>() => http.get<AccountPreferencesView<P>>("/api/account/preferences"),
  savePreferences: <P, K extends keyof P & string>(section: K, value: P[K]) =>
    http.put<AccountPreferencesView<P>>("/api/account/preferences", { section, value }),
  /** Staff only (Super Admin, Admin). */
  profile: () => http.get<StaffProfile>("/api/account/profile"),
  updateProfile: (input: { phone: string; city: string }) =>
    http.put<StaffProfile>("/api/account/profile", input),
  /** A data URL, or null to remove the photo. */
  setPhoto: (photo: string | null) =>
    http.put<StaffProfile>("/api/account/profile/photo", { photo }),
};

/** The programme rules any signed-in user may see. */
export interface ProgrammeRules {
  timezone: string;
  currency: string;
  emailDelivery: boolean;
  attributionDays: number;
  clickDedupeMinutes: number;
  /** Days a new commission waits before it can be paid out (sales agents have their own). */
  commissionValidationDays: number;
  payoutMin: number;
  payoutMax: number;
}

export const platformSettingsApi = {
  /** Staff only — the platform values (editable block for the Super Admin). */
  get: () => http.get<PlatformSettings>("/api/settings/platform"),
  /** Super Admin only — saves one whole section; the server validates every value. */
  save: <K extends PlatformSettingsSection>(
    section: K,
    value: PlatformSettingsSections[K],
    verification?: { password: string; code: string },
  ) =>
    http.put<PlatformSettings & { changed: string[] }>("/api/settings/platform", {
      section,
      value,
      ...verification,
    }),
  public: () => http.get<PublicPlatformSettings>("/api/settings/public"),
  programme: () => http.get<ProgrammeRules>("/api/settings/programme"),
};
