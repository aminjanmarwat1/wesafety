import type { ActivityEntry, ActivityFeedType } from "@/api/activity";
import type { DashboardRange } from "@/services/adminDashboardApi";

/** The Admin activity center's view of the audit trail (adapted from GET /api/activity). */

export type AdminActivityType =
  | "student"
  | "course"
  | "order"
  | "enrollment"
  | "affiliate"
  | "referral"
  | "sales"
  | "commission"
  | "system"
  | "admin";

export type AdminActivityStatus = "completed" | "pending" | "failed";

export interface AdminActivity {
  id: string;
  type: AdminActivityType;
  action: string;
  description: string;
  actor: { name: string; role: string };
  record: { kind: string; id: string; label: string };
  amount?: number | undefined;
  status: AdminActivityStatus;
  important: boolean;
  /** Where the event came from: admin panel, learner portal, system… */
  source: string;
  occurredAt: string;
  details: { label: string; value: string }[];
  failureReason?: string | undefined;
  /** Where the record opens in the Admin portal, when there is a page for it. */
  relatedUrl?: string | null | undefined;
}

export interface ActivityQuery {
  search: string;
  type: AdminActivityType | "all";
  user: string;
  status: AdminActivityStatus | "all";
  range: DashboardRange;
  page: number;
  pageSize: number;
}

export interface ActivityPage {
  items: AdminActivity[];
  total: number;
  page: number;
  pageCount: number;
  stats: { total: number; today: number; important: number; failed: number };
  /** Everyone who appears in the log, for the User filter. */
  users: string[];
}

const TO_ADMIN: Record<ActivityFeedType, AdminActivityType> = {
  student: "student",
  course: "course",
  order: "order",
  enrollment: "enrollment",
  affiliate: "affiliate",
  referral: "referral",
  sales_agent: "sales",
  commission: "commission",
  wallet: "commission",
  payout: "commission",
  loyalty: "system",
  system: "system",
  admin: "admin",
};

/** Admin filter type → feed type sent to the server. */
export const FROM_ADMIN: Record<AdminActivityType, ActivityFeedType> = {
  student: "student",
  course: "course",
  order: "order",
  enrollment: "enrollment",
  affiliate: "affiliate",
  referral: "referral",
  sales: "sales_agent",
  commission: "commission",
  system: "system",
  admin: "admin",
};

export function toAdminActivity(a: ActivityEntry): AdminActivity {
  return {
    id: a.id,
    type: TO_ADMIN[a.type] ?? "system",
    action: a.title,
    description: a.description,
    actor: a.actor,
    record: a.record ?? { kind: a.module, id: a.id, label: a.title },
    ...(a.amount !== null ? { amount: a.amount } : {}),
    status: a.status,
    important: a.important,
    source: a.source,
    occurredAt: a.occurredAt,
    details: a.details,
    ...(a.status === "failed" ? { failureReason: a.description } : {}),
    relatedUrl: a.relatedUrl,
  };
}
