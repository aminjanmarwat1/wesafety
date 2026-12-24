import type { AppNotification } from "@/api/notifications";

export const NOTIFICATION_TABS = [
  "all",
  "unread",
  "course",
  "order",
  "certificate",
  "reward",
] as const;
export type NotificationTab = (typeof NOTIFICATION_TABS)[number];

export type NotificationCategory = "course" | "order" | "certificate" | "reward" | "announcement";
export type NotificationKind =
  | "enrolled"
  | "new_lesson"
  | "assessment"
  | "reminder"
  | "course_completed"
  | "certificate"
  | "certificate_verified"
  | "payment_received"
  | "payment_pending"
  | "payment_failed"
  | "refund"
  | "referral"
  | "reward"
  | "announcement";

export type NotificationLink =
  | { to: "/student/courses/$courseId"; courseId: string }
  | { to: "/student/certificates"; certificate?: string }
  | { to: "/student/orders"; order?: string }
  | { to: "/student/payments"; payment?: string }
  | { to: "/student/referrals" }
  | { to: "/student/loyalty" }
  | { to: "/student/courses" }
  | { to: "/student/enrollments" }
  | { to: "/student/profile" }
  | { to: "/student/dashboard" };

export interface StudentNotification {
  id: string;
  category: NotificationCategory;
  kind: NotificationKind;
  title: string;
  description: string;
  at: string;
  read: boolean;
  link: NotificationLink | null;
}

function kindOf(n: AppNotification): NotificationKind {
  const t = n.type;
  if (t === "order.paid") return "payment_received";
  if (t === "order.refunded") return "refund";
  if (t === "payment.failed") return "payment_failed";
  if (t === "enrollment.activated") return "enrolled";
  if (t === "enrollment.completed")
    return n.category === "certificate" ? "certificate" : "course_completed";
  if (t.startsWith("enrollment.")) return "reminder";
  if (t.startsWith("loyalty.")) return "reward";
  return "announcement";
}

/** A real notification in the learner portal's shape. */
export function toStudentNotification(n: AppNotification): StudentNotification {
  const url = n.actionUrl ?? "";
  const link: NotificationLink | null =
    url === "/student/orders"
      ? n.entity?.type === "order" && n.entity.id
        ? { to: "/student/orders", order: n.entity.id }
        : { to: "/student/orders" }
      : url === "/student/certificates"
        ? { to: "/student/certificates" }
        : url === "/student/enrollments"
          ? { to: "/student/enrollments" }
          : url === "/student/loyalty"
            ? { to: "/student/loyalty" }
            : url === "/student/profile"
              ? { to: "/student/profile" }
              : url
                ? { to: "/student/dashboard" }
                : null;
  return {
    id: n.id,
    category: (["course", "order", "certificate", "reward", "announcement"].includes(n.category)
      ? n.category
      : "announcement") as NotificationCategory,
    kind: kindOf(n),
    title: n.title,
    description: n.message,
    at: n.createdAt,
    read: n.isRead,
    link,
  };
}
