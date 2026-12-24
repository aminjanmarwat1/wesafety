import type { RewardStatus, RewardStatusFilter } from "@/api/referrals";

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

export type ReferralDatePreset = "all" | "30d" | "90d" | "12m";

export const REFERRAL_PAGE_SIZES = [10, 25, 50] as const;

/** Referral commissions (rewards) — the commission statuses as staff see them elsewhere. */
export const REWARD_STATUS_META: Record<RewardStatus, { label: string; tone: Tone }> = {
  pending: { label: "Pending", tone: "warning" },
  available: { label: "Available", tone: "info" },
  paid: { label: "Paid out", tone: "success" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  reversed: { label: "Reversed", tone: "danger" },
};

export const REWARD_STATUS_FILTERS: { id: RewardStatusFilter | "all"; label: string }[] = [
  { id: "all", label: "All statuses" },
  { id: "awaiting", label: "Awaiting payout" },
  { id: "pending", label: "Pending" },
  { id: "available", label: "Available" },
  { id: "paid", label: "Paid out" },
  { id: "reversed", label: "Reversed" },
  { id: "cancelled", label: "Cancelled" },
];

export const DATE_PRESETS: { id: ReferralDatePreset; label: string }[] = [
  { id: "all", label: "All time" },
  { id: "30d", label: "Last 30 days" },
  { id: "90d", label: "Last 90 days" },
  { id: "12m", label: "Last 12 months" },
];

export const REJECT_REFERRAL_REASONS = [
  "Self-referral",
  "Customer was already registered",
  "Duplicate referral for the same order",
  "Referrer broke programme rules",
  "Other",
];
