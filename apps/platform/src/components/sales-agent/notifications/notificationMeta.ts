import {
  AlarmClock,
  CalendarClock,
  Coins,
  Gift,
  Megaphone,
  Send,
  ShoppingCart,
  Trophy,
  Undo2,
  UserPlus,
  UserRoundCheck,
  Wallet,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import type { AppNotification } from "@/api/notifications";
import type { CommissionStatus } from "@/api/sales";

export type NotificationCategory = "leads" | "sales" | "commissions" | "payouts" | "system";
export type NotificationKind =
  | "lead_assigned"
  | "follow_up"
  | "follow_up_overdue"
  | "customer_converted"
  | "order_completed"
  | "target_milestone"
  | "commission_available"
  | "commission_reversed"
  | "reward"
  | "payout_completed"
  | "payout_rejected"
  | "payout_requested"
  | "system";

/** Where a notification leads (the UI turns this into a route). */
export type NotificationLink =
  | { page: "lead"; id: string }
  | { page: "customer"; id: string }
  | { page: "order"; id: string }
  | { page: "commissions"; status?: CommissionStatus | undefined }
  | { page: "payout"; id: string }
  | { page: "targets" }
  | { page: "wallet" }
  | { page: "enrollments" }
  | { page: "url"; url: string };

export interface SalesNotification {
  id: string;
  category: NotificationCategory;
  kind: NotificationKind;
  title: string;
  description: string;
  at: string;
  read: boolean;
  link: NotificationLink | null;
}

export interface NotificationsResult {
  items: SalesNotification[];
  unread: Record<NotificationCategory | "all", number>;
  total: Record<NotificationCategory | "all", number>;
}

function kindOf(type: string): NotificationKind {
  if (type === "sales.lead_assigned") return "lead_assigned";
  if (type === "sales.follow_up_due") return "follow_up";
  if (type === "sales.target_set") return "target_milestone";
  if (type === "sale.payment_verified" || type.startsWith("order.")) return "order_completed";
  if (type === "commission.created" || type === "commission.available")
    return "commission_available";
  if (type.startsWith("commission.")) return "commission_reversed";
  if (type === "payout.completed") return "payout_completed";
  if (type === "payout.rejected" || type === "payout.failed" || type === "payout.cancelled")
    return "payout_rejected";
  if (type.startsWith("payout.") || type.startsWith("wallet.")) return "payout_requested";
  return "system";
}

/** A real notification in the Sales Agent portal's shape. */
export function toSalesNotification(n: AppNotification): SalesNotification {
  const id = n.entity?.id ?? "";
  const link: NotificationLink | null = !n.actionUrl
    ? null
    : n.entity?.type === "lead" && id
      ? { page: "lead", id }
      : n.entity?.type === "order" && id
        ? { page: "order", id }
        : n.entity?.type === "payout" && id
          ? { page: "payout", id }
          : n.entity?.type === "commission"
            ? { page: "commissions" }
            : n.entity?.type === "sales_target"
              ? { page: "targets" }
              : n.entity?.type === "wallet"
                ? { page: "wallet" }
                : { page: "url", url: n.actionUrl };
  return {
    id: n.id,
    category: (["leads", "sales", "commissions", "payouts", "system"].includes(n.category)
      ? n.category
      : "system") as NotificationCategory,
    kind: kindOf(n.type),
    title: n.title,
    description: n.message,
    at: n.createdAt,
    read: n.isRead,
    link,
  };
}

export type NotificationTab = "all" | "unread" | NotificationCategory;

export const NOTIFICATION_TABS: { value: NotificationTab; label: string }[] = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "leads", label: "Leads" },
  { value: "sales", label: "Sales" },
  { value: "commissions", label: "Commissions" },
  { value: "payouts", label: "Payouts" },
  { value: "system", label: "System" },
];

/** Icon and colour per kind — blue by default, green for good news, red for problems. */
export const KIND: Record<NotificationKind, { icon: LucideIcon; tone: string }> = {
  lead_assigned: { icon: UserPlus, tone: "bg-primary-soft text-primary" },
  follow_up: { icon: CalendarClock, tone: "bg-primary-soft text-primary" },
  follow_up_overdue: { icon: AlarmClock, tone: "bg-destructive/10 text-destructive" },
  customer_converted: { icon: UserRoundCheck, tone: "bg-success-soft text-success" },
  order_completed: { icon: ShoppingCart, tone: "bg-primary-soft text-primary" },
  target_milestone: { icon: Trophy, tone: "bg-warning-soft text-warning" },
  commission_available: { icon: Coins, tone: "bg-success-soft text-success" },
  commission_reversed: { icon: Undo2, tone: "bg-muted text-muted-foreground" },
  reward: { icon: Gift, tone: "bg-success-soft text-success" },
  payout_completed: { icon: Wallet, tone: "bg-success-soft text-success" },
  payout_rejected: { icon: XCircle, tone: "bg-destructive/10 text-destructive" },
  payout_requested: { icon: Send, tone: "bg-primary-soft text-primary" },
  system: { icon: Megaphone, tone: "bg-muted text-muted-foreground" },
};

const DAY = 86_400_000;
const startOfDay = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** "Today", "Yesterday", "Earlier this week" or "Older". */
export function dayGroup(iso: string, now = Date.now()) {
  const diff = Math.round((startOfDay(now) - startOfDay(new Date(iso).getTime())) / DAY);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff < 7) return "Earlier this week";
  return "Older";
}

/** "Just now", "12 min ago", "3 h ago", "Yesterday, 14:05" or "24 Sept, 11:00". */
export function relativeTime(iso: string, now = Date.now()) {
  const t = new Date(iso).getTime();
  const mins = Math.round((now - t) / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const time = new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (startOfDay(t) === startOfDay(now)) return `${Math.round(mins / 60)} h ago`;
  if (startOfDay(now) - startOfDay(t) === DAY) return `Yesterday, ${time}`;
  return `${new Date(t).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}, ${time}`;
}

export const fullTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
