import type { PayoutMethod, PayoutStatus } from "@/api/payouts";

export const PAYOUT_STATUS: Record<
  PayoutStatus,
  {
    label: string;
    tone: "success" | "warning" | "info" | "danger" | "neutral";
    description: string;
  }
> = {
  pending: {
    label: "Pending",
    tone: "warning",
    description: "Waiting for the TST finance team to review it. You can still cancel it.",
  },
  under_review: {
    label: "Under review",
    tone: "warning",
    description: "The TST finance team is checking your request.",
  },
  approved: {
    label: "Approved",
    tone: "info",
    description: "Approved — it will be sent to your account shortly.",
  },
  processing: {
    label: "Processing",
    tone: "info",
    description: "The transfer is on its way to your account.",
  },
  paid: { label: "Paid", tone: "success", description: "Sent to your account." },
  rejected: {
    label: "Rejected",
    tone: "danger",
    description: "Declined — the amount is back in your available balance.",
  },
  cancelled: {
    label: "Cancelled",
    tone: "neutral",
    description: "Withdrawn — the amount is back in your available balance.",
  },
  failed: {
    label: "Failed",
    tone: "danger",
    description: "The transfer didn't go through — the amount is back in your available balance.",
  },
};

export const PAYOUT_TABS: { value: "all" | PayoutStatus; label: string }[] = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "under_review", label: "Under review" },
  { value: "approved", label: "Approved" },
  { value: "processing", label: "Processing" },
  { value: "paid", label: "Paid" },
  { value: "rejected", label: "Rejected" },
  { value: "cancelled", label: "Cancelled" },
  { value: "failed", label: "Failed" },
];

export const PAYOUT_STATUSES: PayoutStatus[] = [
  "pending",
  "under_review",
  "approved",
  "processing",
  "paid",
  "rejected",
  "cancelled",
  "failed",
];

export const PAYOUT_METHODS: { key: PayoutMethod; label: string }[] = [
  { key: "bank_transfer", label: "Bank transfer" },
  { key: "jazzcash", label: "JazzCash" },
  { key: "easypaisa", label: "Easypaisa" },
];

export interface PayoutsQuery {
  status: "all" | PayoutStatus;
  method: "all" | PayoutMethod;
  /** Requested between (YYYY-MM-DD). */
  from: string;
  to: string;
  /** PKR */
  min: string;
  max: string;
  page: number;
  pageSize: number;
}

export const PAYOUT_PAGE_SIZES = [20, 50, 100] as const;
