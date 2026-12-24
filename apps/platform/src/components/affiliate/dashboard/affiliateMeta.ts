import { toast } from "sonner";
import type {
  AffiliateRangePreset,
  LinkStatus,
  ReferralStatus,
  TransactionStatus,
  TransactionType,
} from "@/lib/affiliatePortal";

export const RANGE_PRESETS: { value: Exclude<AffiliateRangePreset, "custom">; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "7d", label: "7 Days" },
  { value: "30d", label: "30 Days" },
  { value: "month", label: "This Month" },
];

export const isRangePreset = (v: unknown): v is AffiliateRangePreset =>
  v === "today" ||
  v === "7d" ||
  v === "30d" ||
  v === "month" ||
  v === "3m" ||
  v === "year" ||
  v === "custom";

/** Performance offers longer ranges instead of This Month. */
export const PERFORMANCE_PRESETS: {
  value: Exclude<AffiliateRangePreset, "custom">;
  label: string;
}[] = [
  { value: "today", label: "Today" },
  { value: "7d", label: "7 Days" },
  { value: "30d", label: "30 Days" },
  { value: "3m", label: "3 Months" },
  { value: "year", label: "This Year" },
];

/** "vs previous 7 days" etc. for KPI hints. */
export function comparisonHint(preset: AffiliateRangePreset) {
  switch (preset) {
    case "today":
      return "so far today";
    case "7d":
      return "vs previous 7 days";
    case "30d":
      return "vs previous 30 days";
    case "month":
      return "vs previous period";
    case "3m":
      return "vs previous 3 months";
    case "year":
      return "since 1 January";
    case "custom":
      return "vs previous period";
  }
}

export const REFERRAL_STATUS: Record<
  ReferralStatus,
  { label: string; tone: "success" | "warning" | "danger" }
> = {
  converted: { label: "Converted", tone: "success" },
  pending: { label: "Pending", tone: "warning" },
  rejected: { label: "Rejected", tone: "danger" },
};

export const TXN_TYPE: Record<TransactionType, string> = {
  commission: "Commission",
  payout: "Payout",
  reward: "Reward",
  adjustment: "Adjustment",
  refund: "Refund",
};

export const TXN_STATUS: Record<
  TransactionStatus,
  { label: string; tone: "success" | "warning" | "info" | "neutral" | "danger" }
> = {
  completed: { label: "Completed", tone: "success" },
  pending: { label: "Pending", tone: "warning" },
  processing: { label: "Processing", tone: "info" },
  rejected: { label: "Rejected", tone: "danger" },
};

export function whenLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (d.getTime() >= startToday) return `Today, ${time}`;
  if (d.getTime() >= startToday - 86_400_000) return `Yesterday, ${time}`;
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export const LINK_STATUS: Record<LinkStatus, { label: string; tone: "success" | "neutral" }> = {
  active: { label: "Active", tone: "success" },
  disabled: { label: "Disabled", tone: "neutral" },
};

/** Copies a referral URL and confirms it. */
export function copyLink(url: string) {
  void navigator.clipboard?.writeText(url);
  toast.success("Referral link copied.");
}

/** KAMRAN-OCTOBER-PROMO from "October promo" (max 24 characters). */
export function suggestCode(prefix: string, name: string) {
  const tail = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${prefix}${tail ? `-${tail}` : ""}`.slice(0, 24).replace(/-+$/, "");
}
