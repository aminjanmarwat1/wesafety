import { linkLabel, splitUrl, type AppNotification } from "@/api/notifications";

/** The Admin Notification Center's view of a notification (adapted from the API). */

export type NotificationCategory = "system" | "orders" | "students" | "affiliates" | "financial";
export type NotificationTab = "all" | "unread" | NotificationCategory;
export type NotificationPriority = "high" | "normal";
export type NotificationKind =
  | "order_paid"
  | "order_failed"
  | "refund_requested"
  | "order_pending"
  | "student_joined"
  | "course_completed"
  | "redemption"
  | "affiliate_applied"
  | "affiliate_suspended"
  | "affiliate_milestone"
  | "payout_review"
  | "payout_completed"
  | "commission_available"
  | "adjustment_approval"
  | "payout_run"
  | "maintenance"
  | "security"
  | "export_ready"
  | "feature";
export type NotificationDate = "all" | "today" | "7d" | "30d";

export interface NotificationLink {
  label: string;
  to: string;
  params?: Record<string, string>;
  search?: Record<string, string>;
}

export interface AdminNotification {
  id: string;
  category: NotificationCategory;
  kind: NotificationKind;
  priority: NotificationPriority;
  title: string;
  description: string;
  /** Longer text for the detail drawer. */
  body: string;
  createdAt: string;
  read: boolean;
  actor: string;
  link: NotificationLink | null;
  details: { label: string; value: string }[];
}

export interface NotificationQuery {
  tab: NotificationTab;
  search: string;
  priority: NotificationPriority | "all";
  date: NotificationDate;
  page: number;
  pageSize: number;
}

export interface NotificationListResult {
  items: AdminNotification[];
  total: number;
  page: number;
  pageCount: number;
  counts: Record<NotificationTab, { total: number; unread: number }>;
}

export const NOTIFICATION_TABS: NotificationTab[] = [
  "all",
  "unread",
  "system",
  "orders",
  "students",
  "affiliates",
  "financial",
];

/** Event type → the icon family the Admin UI already draws. */
function kindOf(type: string): NotificationKind {
  if (type === "order.paid" || type === "sale.payment_verified") return "order_paid";
  if (type === "payment.failed") return "order_failed";
  if (type === "order.refunded") return "refund_requested";
  if (type === "payment.awaiting_verification") return "order_pending";
  if (type === "student.registered") return "student_joined";
  if (type.startsWith("enrollment.")) return "course_completed";
  if (type.startsWith("loyalty.")) return "redemption";
  if (type === "affiliate.applied") return "affiliate_applied";
  if (type.startsWith("affiliate.")) return "affiliate_suspended";
  if (type === "payout.review") return "payout_review";
  if (type.startsWith("payout.")) return "payout_completed";
  if (type.startsWith("commission.")) return "commission_available";
  if (type.startsWith("wallet.")) return "adjustment_approval";
  if (type.startsWith("security.")) return "security";
  if (type.startsWith("system.")) return "maintenance";
  return "feature";
}

export function toAdminNotification(n: AppNotification): AdminNotification {
  const link = n.actionUrl ? { label: linkLabel(n), ...splitUrl(n.actionUrl) } : null;
  return {
    id: n.id,
    category: (["system", "orders", "students", "affiliates", "financial"].includes(n.category)
      ? n.category
      : "system") as NotificationCategory,
    kind: kindOf(n.type),
    priority: n.priority,
    title: n.title,
    description: n.message,
    body: "",
    createdAt: n.createdAt,
    read: n.isRead,
    actor: n.actor,
    link,
    details: n.details,
  };
}
