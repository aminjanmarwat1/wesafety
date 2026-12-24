/**
 * Notifications — the signed-in user's own, from the Core PHP API (NotificationService). They are
 * created by backend business events only; the browser can read, mark, delete / restore them and
 * change preferences. Every portal uses this one module.
 */
import { http } from "./client";

export type NotificationSeverity = "info" | "success" | "warning" | "error";

export interface AppNotification {
  /** Public id (UUID). */
  id: string;
  /** The recipient portal's tab, e.g. "financial" (Admin) or "commissions" (affiliate). */
  category: string;
  /** The event, e.g. "payout.approved". */
  type: string;
  severity: NotificationSeverity;
  priority: "normal" | "high";
  title: string;
  message: string;
  /** Path inside the recipient's own portal (may carry a query string). */
  actionUrl: string | null;
  entity: { type: string; id: string | null } | null;
  actor: string;
  details: { label: string; value: string }[];
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationQuery {
  tab?: string;
  search?: string;
  priority?: "all" | "high" | "normal";
  date?: "all" | "today" | "7d" | "30d";
  page?: number;
  pageSize?: number;
}

export interface NotificationList {
  items: AppNotification[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  unreadCount: number;
  /** Per tab (incl. "all" and "unread"): how many, and how many unread. */
  counts: Record<string, { total: number; unread: number }>;
  tabs: string[];
}

export interface NotificationChange {
  changed: number;
  unreadCount: number;
}

export interface NotificationSummary {
  unreadCount: number;
  latest: AppNotification[];
  /** Server time of the newest stored / newest unread notification (null when there is none). */
  newestAt: string | null;
  newestUnreadAt: string | null;
}

export interface NotificationPreferences<T = Record<string, unknown>> {
  portal: "admin" | "affiliate" | "sales_agent" | "student";
  preferences: T;
  defaults: T;
  /** The platform has no e-mail delivery yet: e-mail switches are stored only. */
  emailDelivery: boolean;
}

const q = (query: NotificationQuery) => ({
  tab: query.tab && query.tab !== "all" ? query.tab : undefined,
  search: query.search?.trim() || undefined,
  priority: query.priority && query.priority !== "all" ? query.priority : undefined,
  date: query.date && query.date !== "all" ? query.date : undefined,
  page: query.page,
  pageSize: query.pageSize,
});

export const notificationsApi = {
  list: (query: NotificationQuery = {}) =>
    http.get<NotificationList>("/api/notifications", q(query)),
  /** The bell: unread count and the latest few. */
  summary: (latest = 0) =>
    http.get<NotificationSummary>("/api/notifications/unread-count", {
      latest: latest || undefined,
    }),
  get: (id: string) => http.get<AppNotification>(`/api/notifications/${id}`),
  setRead: (id: string, read = true) =>
    http.post<{ notification: AppNotification; unreadCount: number }>(
      `/api/notifications/${id}/read`,
      { read },
    ),
  setReadMany: (ids: string[], read = true) =>
    http.post<NotificationChange>("/api/notifications/read", { ids, read }),
  /** Marks every unread notification matching the filters (a tab, search, date…) as read. */
  markAllRead: (query: Omit<NotificationQuery, "page" | "pageSize"> = {}) =>
    http.post<NotificationChange>("/api/notifications/read-all", q(query)),
  remove: (ids: string[]) => http.post<NotificationChange>("/api/notifications/delete", { ids }),
  restore: (ids: string[]) => http.post<NotificationChange>("/api/notifications/restore", { ids }),
  preferences: <T>() => http.get<NotificationPreferences<T>>("/api/notifications/preferences"),
  savePreferences: <T>(preferences: T) =>
    http.put<NotificationPreferences<T>>("/api/notifications/preferences", { preferences }),
};

/** "/admin/loyalty/redemptions?rdm=RDM-00001" → { to, search } for a router Link. */
export function splitUrl(url: string): { to: string; search: Record<string, string> } {
  const [to = "/", query = ""] = url.split("?");
  return { to, search: Object.fromEntries(new URLSearchParams(query)) };
}

/** Button text for a notification's link. */
export function linkLabel(n: Pick<AppNotification, "entity" | "type">) {
  const kind = n.entity?.type ?? "";
  return (
    {
      order: "View order",
      enrollment: "View enrollment",
      commission: "View commission",
      payout: "View payout",
      wallet: "View wallet",
      affiliate: "View affiliate",
      referral: "View referrals",
      student: "View student",
      redemption: "View redemption",
      lead: "View leads",
      sales_target: "View targets",
      loyalty_account: "View points",
      loyalty_transaction: "View points",
      user: "Account settings",
    }[kind] ?? "Open"
  );
}
