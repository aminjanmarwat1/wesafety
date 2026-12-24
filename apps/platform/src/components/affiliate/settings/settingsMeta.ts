import { Bell, Link2, Settings2, ShieldCheck, Wallet } from "lucide-react";

export type SettingsSectionKey = "general" | "notifications" | "referral" | "payout" | "security";

/** The affiliate's notification preferences (stored on the server by NotificationService). */
export interface AffiliateNotificationPrefs {
  email: boolean;
  referrals: boolean;
  commissions: boolean;
  payouts: boolean;
  campaigns: boolean;
}

export const AFFILIATE_NOTIFICATION_DEFAULTS: AffiliateNotificationPrefs = {
  email: true,
  referrals: true,
  commissions: true,
  payouts: true,
  campaigns: true,
};

export interface AffiliateSettingsView {
  notifications: AffiliateNotificationPrefs;
  /** False while the platform has no email delivery — email preferences are only stored. */
  emailDelivery: boolean;
}

export const AFFILIATE_SETTINGS_SECTIONS: {
  key: SettingsSectionKey;
  label: string;
  description: string;
  icon: typeof Bell;
}[] = [
  {
    key: "general",
    label: "General",
    description: "Language, time zone and currency for your account.",
    icon: Settings2,
  },
  {
    key: "notifications",
    label: "Notifications",
    description: "Choose what TST tells you about.",
    icon: Bell,
  },
  {
    key: "referral",
    label: "Referral Preferences",
    description: "Defaults for new referral links and how your visits are tracked.",
    icon: Link2,
  },
  {
    key: "payout",
    label: "Payout Preferences",
    description: "Where payouts go, and how you hear about them.",
    icon: Wallet,
  },
  {
    key: "security",
    label: "Security",
    description: "Your password and the devices signed in to your account.",
    icon: ShieldCheck,
  },
];

export const SETTINGS_SECTION_KEYS = AFFILIATE_SETTINGS_SECTIONS.map((s) => s.key);
