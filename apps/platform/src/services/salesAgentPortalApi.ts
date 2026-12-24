/**
 * Sales Agent portal Settings types and defaults. Settings are real: notification preferences (src/api/notifications.ts) and the
 * sales / display preferences (account preferences, src/api/settings.ts) are stored on the server.
 */
import { SalesFieldError, type LeadPriority } from "@/api/sales";

export { SalesFieldError };

export interface SalesNotificationPrefs {
  newLead: boolean;
  followUp: boolean;
  order: boolean;
  commission: boolean;
  payout: boolean;
  target: boolean;
  /** Stored for when the platform has email delivery (it has none yet). */
  email: boolean;
}

/** The account preferences the Sales Agent portal stores on the server. */
export interface SalesPreferences {
  sales: {
    leadPriority: LeadPriority;
    /** How courses are ordered wherever you pick one. */
    courseView: "price" | "popular" | "name";
  };
  display: {
    theme: "light" | "dark" | "system";
    /** Icon-only sidebar. */
    compact: boolean;
    density: "comfortable" | "compact";
  };
}

export interface SalesAgentSettings extends SalesPreferences {
  notifications: SalesNotificationPrefs;
  /** False while the platform has no email delivery. */
  emailDelivery: boolean;
  savedAt: { sales: string | null; display: string | null };
}

export type SettingsSection = "notifications" | "sales" | "display";

export const DEFAULT_SETTINGS: Pick<SalesAgentSettings, SettingsSection> = {
  notifications: {
    newLead: true,
    followUp: true,
    order: true,
    commission: true,
    payout: true,
    target: true,
    email: false,
  },
  sales: { leadPriority: "medium", courseView: "price" },
  display: { theme: "light", compact: false, density: "comfortable" },
};
