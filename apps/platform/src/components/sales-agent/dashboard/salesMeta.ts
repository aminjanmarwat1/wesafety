import type { CommissionStatus, FollowUpPriority, FollowUpStatus, LeadStatus } from "@/api/sales";

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

export const LEAD_STATUS: Record<LeadStatus, { label: string; tone: Tone; next: string }> = {
  new: { label: "New", tone: "info", next: "Call pending" },
  contacted: { label: "Contacted", tone: "neutral", next: "Awaiting reply" },
  interested: { label: "Interested", tone: "info", next: "Send proposal" },
  follow_up: { label: "Follow-up", tone: "warning", next: "Follow-up booked" },
  qualified: { label: "Qualified", tone: "success", next: "Ready to enrol" },
  converted: { label: "Converted", tone: "success", next: "Closed · won" },
  lost: { label: "Lost", tone: "danger", next: "Closed · lost" },
};

export const COMMISSION_STATUS: Record<CommissionStatus, { label: string; tone: Tone }> = {
  pending: { label: "Pending", tone: "warning" },
  available: { label: "Available", tone: "info" },
  paid: { label: "Paid", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
  reversed: { label: "Reversed", tone: "neutral" },
};

export const COMMISSION_STATUSES: CommissionStatus[] = [
  "pending",
  "available",
  "paid",
  "rejected",
  "reversed",
];

export const PRIORITY: Record<FollowUpPriority, { label: string; dot: string }> = {
  high: { label: "High", dot: "bg-destructive" },
  medium: { label: "Medium", dot: "bg-warning" },
  low: { label: "Low", dot: "bg-subtle-foreground" },
};

export const FOLLOW_UP_STATUS: Record<FollowUpStatus, { label: string; tone: Tone }> = {
  due: { label: "Due", tone: "info" },
  done: { label: "Done", tone: "success" },
  overdue: { label: "Overdue", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** "Today, 14:30", "Tomorrow, 10:00", "Yesterday, 09:12" or "24 Sept, 11:00". */
export function when(iso: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const diff = Math.floor((d.getTime() - start.getTime()) / 86_400_000);
  if (diff === 0) return `Today, ${time(iso)}`;
  if (diff === 1) return `Tomorrow, ${time(iso)}`;
  if (diff === -1) return `Yesterday, ${time(iso)}`;
  return `${d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}, ${time(iso)}`;
}

export const timeOnly = time;
