import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  Award,
  Banknote,
  CalendarClock,
  CheckCircle2,
  Clock,
  Coins,
  CreditCard,
  FileDown,
  GraduationCap,
  Megaphone,
  PauseCircle,
  ShieldAlert,
  Sparkles,
  Trophy,
  Undo2,
  UserPlus,
  Wrench,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type {
  NotificationCategory,
  NotificationKind,
  NotificationLink,
} from "@/components/admin/notifications/notificationTypes";
import { CATEGORY_LABEL } from "./notificationMeta";

const KIND_ICON: Record<NotificationKind, typeof Clock> = {
  order_paid: CreditCard,
  order_failed: XCircle,
  refund_requested: Undo2,
  order_pending: Clock,
  student_joined: UserPlus,
  course_completed: GraduationCap,
  redemption: Award,
  affiliate_applied: Megaphone,
  affiliate_suspended: PauseCircle,
  affiliate_milestone: Trophy,
  payout_review: Banknote,
  payout_completed: CheckCircle2,
  commission_available: Coins,
  adjustment_approval: AlertTriangle,
  payout_run: CalendarClock,
  maintenance: Wrench,
  security: ShieldAlert,
  export_ready: FileDown,
  feature: Sparkles,
};

const CATEGORY_TINT: Record<NotificationCategory, string> = {
  system: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  orders: "bg-primary-soft text-primary",
  students: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  affiliates: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
  financial: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
};

export function NotificationIcon({
  kind,
  category,
  size = "md",
}: {
  kind: NotificationKind;
  category: NotificationCategory;
  size?: "sm" | "md" | "lg";
}) {
  const Icon = KIND_ICON[kind];
  const danger = kind === "order_failed" || kind === "security";
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center rounded-xl",
        size === "lg" ? "size-12" : size === "sm" ? "size-8" : "size-10",
        danger ? "bg-destructive/10 text-destructive" : CATEGORY_TINT[category],
      )}
    >
      <Icon className={size === "lg" ? "size-6" : size === "sm" ? "size-4" : "size-5"} />
    </span>
  );
}

export function CategoryBadge({ category }: { category: NotificationCategory }) {
  return (
    <span
      className={cn(
        "inline-flex rounded px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide",
        CATEGORY_TINT[category],
      )}
    >
      {CATEGORY_LABEL[category]}
    </span>
  );
}

/** Link to the record a notification is about. Paths come from the notification itself. */
export function NotificationTarget({
  link,
  className,
  onClick,
  children,
}: {
  link: NotificationLink;
  className?: string;
  onClick?: () => void;
  children?: ReactNode;
}) {
  return (
    <Link
      to={link.to as "/admin/dashboard"}
      params={link.params as never}
      search={(link.search ?? {}) as never}
      className={className}
      onClick={onClick}
    >
      {children ?? link.label}
    </Link>
  );
}
