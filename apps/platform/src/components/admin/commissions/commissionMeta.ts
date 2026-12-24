import type { ApiCommissionStatus, ApiRuleSource } from "@/api/commissions";
import type { RuleState } from "@/api/commission-rules";

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

export const COMMISSION_PAGE_SIZES = [10, 25, 50] as const;

export const COMMISSION_VIEWS: ApiCommissionStatus[] = [
  "pending",
  "available",
  "paid",
  "cancelled",
  "reversed",
];

export const STATUS_META: Record<ApiCommissionStatus, { label: string; tone: Tone; hint: string }> =
  {
    pending: { label: "Pending", tone: "warning", hint: "In the validation period" },
    available: { label: "Available", tone: "info", hint: "Validated — waiting for a payout" },
    paid: { label: "Paid", tone: "success", hint: "Paid out to the affiliate" },
    cancelled: { label: "Cancelled", tone: "danger", hint: "Voided before it became available" },
    reversed: { label: "Reversed", tone: "neutral", hint: "Refunded in full or clawed back" },
  };

export const RULE_STATE_META: Record<RuleState, { label: string; tone: Tone }> = {
  active: { label: "Active", tone: "success" },
  scheduled: { label: "Scheduled", tone: "info" },
  expired: { label: "Ended", tone: "neutral" },
  inactive: { label: "Inactive", tone: "neutral" },
};

export const SOURCE_LABEL: Record<ApiRuleSource, string> = {
  rule: "Custom rule",
  affiliate_rate: "Affiliate rate",
  course_rate: "Course rate",
  default: "Programme default",
};

export type DatePreset = "all" | "30d" | "90d" | "12m";

export const DATE_PRESETS: { id: DatePreset; label: string }[] = [
  { id: "all", label: "All time" },
  { id: "30d", label: "Last 30 days" },
  { id: "90d", label: "Last 90 days" },
  { id: "12m", label: "Last 12 months" },
];

export const REVERSE_COMMISSION_REASONS = [
  "Fraudulent or self-referred sale",
  "Duplicate commission for the same sale",
  "Affiliate broke programme rules",
  "Sale wasn't made by this affiliate",
  "Other",
];

export const TITLES: Partial<Record<ApiCommissionStatus, string>> = {
  pending: "Pending commissions",
  available: "Available commissions",
  paid: "Paid commissions",
  cancelled: "Cancelled commissions",
  reversed: "Reversed commissions",
};

/** "12%" or "PKR 1,500 flat" (from the API summary when present). */
export const rateText = (c: {
  rateType: "percent" | "fixed";
  rate: number;
  rateSummary?: string;
}) =>
  c.rateSummary ??
  (c.rateType === "fixed" ? `PKR ${c.rate.toLocaleString("en-US")} flat` : `${c.rate}%`);
