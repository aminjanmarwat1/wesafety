/**
 * Activity feed — the audit trail (user_activity_logs) through GET /api/activity. Staff see the
 * modules their role may view (IP addresses for the Super Admin only); everyone else sees only
 * their own actions. Filters, pagination and KPIs come from the server.
 */
import { http } from "./client";

export type ActivityFeedType =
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

export interface ActivityEntry {
  /** ACT-000123 */
  id: string;
  type: ActivityFeedType;
  module: string;
  action: string;
  title: string;
  description: string;
  actor: { name: string; role: string };
  record: { kind: string; id: string; label: string } | null;
  amount: number | null;
  status: "completed" | "pending" | "failed";
  severity: "info" | "success" | "warning" | "error";
  important: boolean;
  source: string;
  occurredAt: string;
  dateGroup: "today" | "yesterday" | "earlier";
  relatedUrl: string | null;
  ipAddress: string | null;
  details: { label: string; value: string }[];
}

export interface ActivityQuery {
  search?: string;
  type?: ActivityFeedType | "all";
  user?: string;
  status?: "all" | "completed" | "pending" | "failed";
  /** financial · security · staff · system (audit-log tabs). */
  category?: "all" | "financial" | "security" | "staff" | "system";
  range?: "today" | "yesterday" | "7d" | "30d" | "month" | "all" | "custom";
  from?: string | undefined;
  to?: string | undefined;
  page?: number;
  pageSize?: number;
}

export interface ActivityPage {
  items: ActivityEntry[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  period: { preset: string; from: string | null; to: string | null; label: string; days: number };
  stats: {
    total: number;
    today: number;
    important: number;
    failed: number;
    system: number;
    staff: number;
  };
  users: string[];
  types: ActivityFeedType[];
  scope: "staff" | "own";
}

export const activityApi = {
  list: (query: ActivityQuery = {}) =>
    http.get<ActivityPage>("/api/activity", {
      search: query.search?.trim() || undefined,
      type: query.type && query.type !== "all" ? query.type : undefined,
      user: query.user && query.user !== "all" ? query.user : undefined,
      status: query.status && query.status !== "all" ? query.status : undefined,
      category: query.category && query.category !== "all" ? query.category : undefined,
      range: query.range,
      from: query.range === "custom" ? query.from : undefined,
      to: query.range === "custom" ? query.to : undefined,
      page: query.page,
      pageSize: query.pageSize,
    }),
};
