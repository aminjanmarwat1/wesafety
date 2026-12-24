import type { AffiliatePeriod as Period } from "@/api/affiliates";

export const AFFILIATE_PAGE_SIZES = [10, 25, 50] as const;

export const PERIODS: { id: Period; label: string }[] = [
  { id: "all", label: "All time" },
  { id: "30d", label: "Last 30 days" },
  { id: "90d", label: "Last 90 days" },
  { id: "12m", label: "Last 12 months" },
];
export const periodLabel = (period: Period) =>
  PERIODS.find((p) => p.id === period)?.label ?? "All time";

export const PROFILE_TABS = [
  "overview",
  "performance",
  "links",
  "referrals",
  "orders",
  "commissions",
  "materials",
  "activity",
] as const;
export type AffiliateTab = (typeof PROFILE_TABS)[number];

export const TAB_LABELS: Record<AffiliateTab, string> = {
  overview: "Overview",
  performance: "Performance",
  links: "Referral Links",
  referrals: "Referrals",
  orders: "Attributed Orders",
  commissions: "Commissions",
  materials: "Marketing Materials",
  activity: "Activity",
};

export const REJECT_REASONS = [
  "Audience isn't a good fit for our courses",
  "Website or channel couldn't be verified",
  "Promotes unaccredited or misleading offers",
  "Duplicate application",
  "Other",
];

export const SUSPEND_REASONS = [
  "Misleading claims in promotions",
  "Brand guideline violations",
  "Suspected self-referrals or fraud",
  "Requested by the affiliate",
  "Other",
];

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

export const REFERRAL_STATUS: Record<string, { label: string; tone: Tone }> = {
  lead: { label: "Lead", tone: "info" },
  signed_up: { label: "Signed up", tone: "warning" },
  converted: { label: "Converted", tone: "success" },
  lost: { label: "Lost", tone: "neutral" },
};

export const COMMISSION_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: "On hold", tone: "warning" },
  on_hold: { label: "On hold", tone: "warning" },
  approved: { label: "Available", tone: "info" },
  paid: { label: "Paid", tone: "success" },
  reversed: { label: "Reversed", tone: "neutral" },
};

export const PAYOUT_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: "Pending", tone: "warning" },
  under_review: { label: "Under review", tone: "warning" },
  approved: { label: "Approved", tone: "info" },
  processing: { label: "Processing", tone: "info" },
  paid: { label: "Paid", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

/** Percentage change, or null when there's nothing to compare against. */
export function change(current: number, previous: number) {
  if (!previous) return current ? null : 0;
  return ((current - previous) / previous) * 100;
}

export const rate = (m: { clicks: number; conversions: number }) =>
  m.clicks ? (m.conversions / m.clicks) * 100 : 0;

export const formatRate = (value: number) => `${value.toFixed(value && value < 1 ? 2 : 1)}%`;

export function copyText(text: string) {
  return navigator.clipboard.writeText(text);
}
