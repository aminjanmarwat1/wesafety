import type { ActivityEntry } from "@/api/activity";

export type ActivityType =
  | "student"
  | "course"
  | "order"
  | "enrollment"
  | "affiliate"
  | "referral"
  | "sales_agent"
  | "commission"
  | "wallet"
  | "payout"
  | "loyalty"
  | "system"
  | "admin";

export type ActivitySeverity = "info" | "success" | "warning" | "error";

export type ActivityStatus = "completed" | "approved" | "pending" | "failed" | "success";

export type DateGroup = "today" | "yesterday" | "earlier_this_week";

export type ActivityRecord = {
  id: string;
  type: ActivityType;
  action: string;
  description: string;
  user: string;
  role: string;
  entityType: string;
  entityId: string;
  amount?: number;
  status: ActivityStatus;
  severity: ActivitySeverity;
  timestamp: string;
  relativeTime: string;
  dateGroup: DateGroup;
  ipAddress: string;
  relatedUrl: string;
};

export interface ActivityFilterState {
  search: string;
  type: ActivityType | "all";
  user: string;
  status: ActivityStatus | "all";
  dateRange: string;
}

export const DEFAULT_ACTIVITY_FILTERS: ActivityFilterState = {
  search: "",
  type: "all",
  user: "all",
  status: "all",
  dateRange: "last_30_days",
};

function relative(iso: string) {
  const min = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (min < 1) return "Just now";
  if (min < 60) return `${min} minute${min === 1 ? "" : "s"} ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

/** A real audit-trail entry in the shared activity components' shape. */
export function toActivityRecord(e: ActivityEntry): ActivityRecord {
  return {
    id: e.id,
    type: e.type,
    action: e.title,
    description: e.description,
    user: e.actor.name,
    role: e.actor.role,
    entityType: e.record?.kind ?? e.module,
    entityId: e.record?.id ?? "—",
    ...(e.amount !== null ? { amount: e.amount } : {}),
    status: e.status,
    severity: e.severity,
    timestamp: new Date(e.occurredAt).toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }),
    relativeTime: relative(e.occurredAt),
    dateGroup: e.dateGroup === "earlier" ? "earlier_this_week" : e.dateGroup,
    ipAddress: e.ipAddress ?? "—",
    relatedUrl: e.relatedUrl ?? "",
  };
}
