import type {
  ApiPayout,
  PayoutActionKey,
  PayoutMethod,
  PayoutOptions,
  PayoutStatus,
} from "@/api/payouts";

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

export const PAYOUT_PAGE_SIZES = [10, 25, 50] as const;

export const PAYOUT_STATUS_META: Record<PayoutStatus, { label: string; tone: Tone; hint: string }> =
  {
    pending: { label: "Pending", tone: "warning", hint: "Waiting for review" },
    under_review: { label: "Under Review", tone: "warning", hint: "Being checked" },
    approved: { label: "Approved", tone: "info", hint: "Ready to send" },
    processing: { label: "Processing", tone: "info", hint: "Payment on its way" },
    paid: { label: "Paid", tone: "success", hint: "Money sent" },
    rejected: { label: "Rejected", tone: "danger", hint: "Not paid — amount returned" },
    cancelled: { label: "Cancelled", tone: "neutral", hint: "Withdrawn — amount returned" },
    failed: { label: "Failed", tone: "danger", hint: "Payment failed — amount returned" },
  };

/** Statuses shown as tabs. */
export const STATUS_TABS: PayoutStatus[] = [
  "pending",
  "under_review",
  "approved",
  "processing",
  "paid",
  "failed",
  "rejected",
  "cancelled",
];

export const PAGE_TITLES: Partial<Record<PayoutStatus, string>> = {
  pending: "Pending payouts",
  under_review: "Payouts under review",
  approved: "Approved payouts",
  processing: "Processing payouts",
  paid: "Paid payouts",
  failed: "Failed payouts",
  rejected: "Rejected payouts",
  cancelled: "Cancelled payouts",
};

export const METHOD_LABEL: Record<PayoutMethod, string> = {
  bank_transfer: "Bank transfer",
  jazzcash: "JazzCash",
  easypaisa: "Easypaisa",
};

export const METHOD_OPTIONS: { id: PayoutMethod | "all"; label: string }[] = [
  { id: "all", label: "All methods" },
  { id: "bank_transfer", label: "Bank transfer" },
  { id: "jazzcash", label: "JazzCash" },
  { id: "easypaisa", label: "Easypaisa" },
];

export type PayoutDatePreset = "all" | "30d" | "90d" | "12m";

export const DATE_PRESETS: { id: PayoutDatePreset; label: string }[] = [
  { id: "all", label: "All time" },
  { id: "30d", label: "Last 30 days" },
  { id: "90d", label: "Last 90 days" },
  { id: "12m", label: "Last 12 months" },
];

/** A preset → requested-from day (YYYY-MM-DD, local). */
export function presetFrom(preset: PayoutDatePreset): string | undefined {
  if (preset === "all") return undefined;
  const d = new Date();
  if (preset === "30d") d.setDate(d.getDate() - 30);
  else if (preset === "90d") d.setDate(d.getDate() - 90);
  else d.setFullYear(d.getFullYear() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export const REJECT_PAYOUT_REASONS = [
  "Payout details don't match the account holder",
  "Commissions under investigation",
  "Duplicate request",
  "Requested by the affiliate",
  "Other",
];

export const CANCEL_PAYOUT_REASONS = [
  "Requested by the affiliate",
  "Duplicate request",
  "Payout details need to be updated",
  "Other",
];

export const FAIL_PAYOUT_REASONS = [
  "Account closed or blocked",
  "Account details rejected by the bank",
  "Mobile wallet limit exceeded",
  "Returned by the provider",
  "Other",
];

export const ACTION_LABEL: Record<PayoutActionKey, string> = {
  review: "Start review",
  approve: "Approve",
  reject: "Reject",
  cancel: "Cancel payout",
  process: "Send for payment",
  complete: "Mark paid",
  fail: "Mark failed",
};

export const LEDGER_LABEL: Record<"reserve" | "paid" | "reversal", string> = {
  reserve: "Reserved from available",
  paid: "Paid out",
  reversal: "Returned to available",
};

/** Which actions a row offers to this user (the API re-checks every one). */
export function rowActions(
  row: ApiPayout,
  can: PayoutOptions["can"] | undefined,
): PayoutActionKey[] {
  if (!can) return [];
  const s = row.status;
  const out: PayoutActionKey[] = [];
  if (can.review && s === "pending") out.push("review");
  if (can.approve && (s === "pending" || s === "under_review")) out.push("approve");
  if (can.process && s === "approved") out.push("process");
  if (can.process && s === "processing") out.push("complete");
  if (can.approve && (s === "pending" || s === "under_review")) out.push("reject");
  if (can.cancel && (s === "pending" || s === "under_review" || s === "approved"))
    out.push("cancel");
  if (can.process && s === "processing") out.push("fail");
  return out;
}
