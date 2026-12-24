import type { PayoutStatus } from "@/api/sales";

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

export const PAYOUT_STATUSES: PayoutStatus[] = ["pending", "processing", "completed", "rejected"];

export const PAYOUT_STATUS: Record<PayoutStatus, { label: string; tone: Tone }> = {
  pending: { label: "Pending", tone: "warning" },
  processing: { label: "Processing", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
};
