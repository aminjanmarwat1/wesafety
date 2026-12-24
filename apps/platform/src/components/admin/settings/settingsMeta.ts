import {
  Award,
  Bell,
  Coins,
  Monitor,
  Settings2,
  Share2,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import type {
  LandingPage,
  NotificationCategory,
  SettingsSection,
} from "@/services/adminSettingsApi";

export interface SectionMeta {
  key: SettingsSection;
  label: string;
  description: string;
  icon: LucideIcon;
  group: "Personal" | "Programme preferences";
}

export const SECTION_META: SectionMeta[] = [
  {
    key: "general",
    label: "General",
    description: "Start page and how the Admin panel behaves.",
    icon: Settings2,
    group: "Personal",
  },
  {
    key: "profile",
    label: "Profile",
    description: "Your profile at a glance.",
    icon: UserRound,
    group: "Personal",
  },
  {
    key: "notifications",
    label: "Notifications",
    description: "What you're told about, where, and when.",
    icon: Bell,
    group: "Personal",
  },
  {
    key: "display",
    label: "Display preferences",
    description: "Theme, text size and motion.",
    icon: Monitor,
    group: "Personal",
  },
  {
    key: "commissions",
    label: "Commission preferences",
    description: "Defaults for new commission rules and review alerts.",
    icon: Coins,
    group: "Programme preferences",
  },
  {
    key: "referrals",
    label: "Referral preferences",
    description: "How the referral review queue works for you.",
    icon: Share2,
    group: "Programme preferences",
  },
  {
    key: "loyalty",
    label: "Loyalty preferences",
    description: "Safeguards for points adjustments and redemptions.",
    icon: Award,
    group: "Programme preferences",
  },
];

export const SECTION_KEYS = SECTION_META.map((s) => s.key);

export const isSection = (v: unknown): v is SettingsSection =>
  typeof v === "string" && (SECTION_KEYS as string[]).includes(v);

export const LANDING_OPTIONS: { value: LandingPage; label: string }[] = [
  { value: "/admin/dashboard", label: "Dashboard" },
  { value: "/admin/orders", label: "Orders" },
  { value: "/admin/commissions", label: "Commissions" },
  { value: "/admin/payouts", label: "Payouts" },
  { value: "/admin/analytics", label: "Analytics" },
  { value: "/admin/notifications", label: "Notifications" },
];

/** The one date format the panel uses (a personal choice isn't available yet). */
export const DATE_FORMAT_OPTIONS: { value: "d-mmm-yyyy"; label: string }[] = [
  { value: "d-mmm-yyyy", label: "27 Sep 2026" },
];

export const NOTIFICATION_CATEGORIES: {
  key: NotificationCategory;
  label: string;
  description: string;
}[] = [
  { key: "orders", label: "Orders", description: "New orders, failed payments and refunds." },
  { key: "students", label: "Students", description: "Sign-ups, enrollments and completions." },
  {
    key: "affiliates",
    label: "Affiliates & agents",
    description: "Applications, referrals and partner changes.",
  },
  {
    key: "financial",
    label: "Financial",
    description: "Commissions, payout requests and wallet adjustments.",
  },
  {
    key: "system",
    label: "System & security",
    description: "Sign-ins from new devices and changes to your account.",
  },
];

/** "00:00" … "23:30" in half-hour steps, labelled in 12-hour time. */
export const TIME_OPTIONS = Array.from({ length: 48 }, (_, i) => {
  const h = Math.floor(i / 2);
  const m = i % 2 ? "30" : "00";
  const value = `${String(h).padStart(2, "0")}:${m}`;
  const label = `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? "AM" : "PM"}`;
  return { value, label };
});

export const timeLabel = (v: string) => TIME_OPTIONS.find((t) => t.value === v)?.label ?? v;
