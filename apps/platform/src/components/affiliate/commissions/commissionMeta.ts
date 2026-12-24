import type { ApiCommissionStatus } from "@/api/commissions";

export const COMMISSION_STATUS: Record<
  ApiCommissionStatus,
  {
    label: string;
    tone: "success" | "warning" | "info" | "neutral" | "danger";
    description: string;
  }
> = {
  pending: {
    label: "Pending",
    tone: "warning",
    description: "Earned — being validated in case the order is refunded.",
  },
  available: { label: "Available", tone: "info", description: "Validated — waiting for a payout." },
  paid: { label: "Paid", tone: "success", description: "Sent to you in a payout." },
  cancelled: {
    label: "Cancelled",
    tone: "danger",
    description: "Not eligible — voided before it became available.",
  },
  reversed: {
    label: "Reversed",
    tone: "neutral",
    description: "The order was refunded (or the sale was reviewed), so it was taken back.",
  },
};

export type CommissionTab = "all" | "pending" | "available" | "paid" | "reversed";

export const COMMISSION_TABS: { value: CommissionTab; label: string }[] = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "available", label: "Available" },
  { value: "paid", label: "Paid" },
  { value: "reversed", label: "Reversed" },
];

export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
