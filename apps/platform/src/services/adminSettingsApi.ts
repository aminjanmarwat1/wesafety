/**
 * Types and defaults for the signed-in Admin's Settings page. Everything that changes something is
 * stored on the server: the start page, the unsaved-changes warning and display preferences in the
 * account preferences (src/api/settings.ts), notification preferences with NotificationService
 * (src/api/notifications.ts). Programme preferences nothing in the panel reads yet are shown
 * disabled — their defaults below are display values only.
 */

export type LandingPage =
  | "/admin/dashboard"
  | "/admin/orders"
  | "/admin/commissions"
  | "/admin/payouts"
  | "/admin/analytics"
  | "/admin/notifications";

/** Stored on the server (account preferences, section "general"). */
export interface GeneralSettings {
  landingPage: LandingPage;
  confirmUnsaved: boolean;
}

export type NotificationCategory = "orders" | "students" | "affiliates" | "financial" | "system";

/** Stored on the server (notification preferences). */
export interface NotificationSettings {
  channels: Record<NotificationCategory, { inApp: boolean; email: boolean }>;
  digest: "off" | "daily" | "weekly";
  digestTime: string;
  quietHours: boolean;
  quietFrom: string;
  quietTo: string;
  escalations: boolean;
  showBadge: boolean;
  sound: boolean;
}

/** Stored on the server (account preferences, section "display"). */
export interface DisplaySettings {
  theme: "light" | "dark" | "system";
  textSize: "small" | "default" | "large";
  reduceMotion: boolean;
}

/** The account preferences the Admin panel stores on the server. */
export interface AdminPreferences {
  general: GeneralSettings;
  display: DisplaySettings;
}

export interface AdminSettings extends AdminPreferences {
  notifications: NotificationSettings;
}

export type SettingsSection =
  "general" | "profile" | "notifications" | "display" | "commissions" | "referrals" | "loyalty";

export interface AdminSettingsView {
  settings: AdminSettings;
  /** When each stored section was last saved; null while it still uses the defaults. */
  savedAt: { general: string | null; display: string | null; notifications: string | null };
  /** False while the platform has no email delivery — email choices are only stored. */
  emailDelivery: boolean;
}

export const SETTINGS_DEFAULTS: AdminSettings = {
  general: { landingPage: "/admin/dashboard", confirmUnsaved: true },
  notifications: {
    channels: {
      orders: { inApp: true, email: false },
      students: { inApp: true, email: false },
      affiliates: { inApp: true, email: true },
      financial: { inApp: true, email: true },
      system: { inApp: true, email: true },
    },
    digest: "off",
    digestTime: "08:00",
    quietHours: false,
    quietFrom: "22:00",
    quietTo: "07:00",
    escalations: false,
    showBadge: true,
    sound: false,
  },
  display: { theme: "light", textSize: "default", reduceMotion: false },
};

// ---------------------------------------------------------------------------
// Start page — read synchronously by the sign-in redirect, so the server value is
// remembered in this browser after every load / save (a convenience copy only).
// ---------------------------------------------------------------------------

const START_KEY = "tst-admin-start-page";
const LANDING_PAGES: LandingPage[] = [
  "/admin/dashboard",
  "/admin/orders",
  "/admin/commissions",
  "/admin/payouts",
  "/admin/analytics",
  "/admin/notifications",
];

export function rememberAdminStartPage(page: LandingPage) {
  try {
    window.localStorage.setItem(START_KEY, page);
  } catch {
    // Storage unavailable: the redirect falls back to the dashboard.
  }
}

/** The Admin's start page as last read from the server (the dashboard until then). */
export function readAdminStartPage(): LandingPage {
  try {
    const v = typeof window === "undefined" ? null : window.localStorage.getItem(START_KEY);
    return LANDING_PAGES.find((p) => p === v) ?? "/admin/dashboard";
  } catch {
    return "/admin/dashboard";
  }
}
