import React from "react";
import {
  GraduationCap,
  BookOpen,
  ShoppingCart,
  ClipboardList,
  Users,
  Link2,
  UserCheck,
  Coins,
  Wallet,
  ArrowUpRight,
  Sparkles,
  Cpu,
  ShieldCheck,
  CheckCircle2,
  Clock,
  AlertCircle,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { ActivityType, ActivityStatus, ActivitySeverity } from "./activityTypes";

export function getActivityIcon(type: ActivityType, className?: string) {
  const iconClass = className || "size-4";
  switch (type) {
    case "student":
      return <GraduationCap className={iconClass} />;
    case "course":
      return <BookOpen className={iconClass} />;
    case "order":
      return <ShoppingCart className={iconClass} />;
    case "enrollment":
      return <ClipboardList className={iconClass} />;
    case "affiliate":
      return <Users className={iconClass} />;
    case "referral":
      return <Link2 className={iconClass} />;
    case "sales_agent":
      return <UserCheck className={iconClass} />;
    case "commission":
      return <Coins className={iconClass} />;
    case "wallet":
      return <Wallet className={iconClass} />;
    case "payout":
      return <ArrowUpRight className={iconClass} />;
    case "loyalty":
      return <Sparkles className={iconClass} />;
    case "system":
      return <Cpu className={iconClass} />;
    case "admin":
      return <ShieldCheck className={iconClass} />;
    default:
      return <GraduationCap className={iconClass} />;
  }
}

export function getActivityTypeBadge(type: ActivityType) {
  const typeMap: Record<ActivityType, { label: string; className: string }> = {
    student: {
      label: "Student",
      className:
        "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800",
    },
    course: {
      label: "Course",
      className:
        "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800",
    },
    order: {
      label: "Order",
      className:
        "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800",
    },
    enrollment: {
      label: "Enrollment",
      className:
        "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800",
    },
    affiliate: {
      label: "Affiliate",
      className:
        "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800",
    },
    referral: {
      label: "Referral",
      className:
        "bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-800",
    },
    sales_agent: {
      label: "Sales Agent",
      className:
        "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800",
    },
    commission: {
      label: "Commission",
      className:
        "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800",
    },
    wallet: {
      label: "Wallet",
      className:
        "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800",
    },
    payout: {
      label: "Payout",
      className:
        "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800",
    },
    loyalty: {
      label: "Loyalty",
      className:
        "bg-pink-50 text-pink-700 border-pink-200 dark:bg-pink-950/40 dark:text-pink-300 dark:border-pink-800",
    },
    system: {
      label: "System",
      className:
        "bg-slate-50 text-slate-700 border-slate-200 dark:bg-slate-900/40 dark:text-slate-300 dark:border-slate-800",
    },
    admin: {
      label: "Admin",
      className:
        "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800",
    },
  };

  const config = typeMap[type] || { label: type, className: "bg-muted text-muted-foreground" };
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium tracking-tight",
        config.className,
      )}
    >
      {config.label}
    </span>
  );
}

export function getActivityStatusBadge(status: ActivityStatus) {
  switch (status) {
    case "success":
    case "completed":
    case "approved":
      return (
        <Badge
          variant="outline"
          className="border-emerald-200 bg-emerald-50 text-emerald-700 gap-1 text-[11px] font-medium dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-400"
        >
          <CheckCircle2 className="size-3" />
          <span className="capitalize">{status}</span>
        </Badge>
      );
    case "pending":
      return (
        <Badge
          variant="outline"
          className="border-amber-200 bg-amber-50 text-amber-700 gap-1 text-[11px] font-medium dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-400"
        >
          <Clock className="size-3" />
          <span>Pending</span>
        </Badge>
      );
    case "failed":
      return (
        <Badge
          variant="outline"
          className="border-rose-200 bg-rose-50 text-rose-700 gap-1 text-[11px] font-medium dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-400"
        >
          <XCircle className="size-3" />
          <span>Failed</span>
        </Badge>
      );
    default:
      return (
        <Badge variant="outline" className="text-[11px] font-medium">
          {status}
        </Badge>
      );
  }
}

export function getActivityIconContainerClass(severity: ActivitySeverity) {
  switch (severity) {
    case "success":
      return "bg-emerald-50 text-emerald-600 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-400 dark:border-emerald-800";
    case "warning":
      return "bg-amber-50 text-amber-600 border-amber-200 dark:bg-amber-950/50 dark:text-amber-400 dark:border-amber-800";
    case "error":
      return "bg-rose-50 text-rose-600 border-rose-200 dark:bg-rose-950/50 dark:text-rose-400 dark:border-rose-800";
    case "info":
    default:
      return "bg-primary-soft text-primary border-primary/20 dark:bg-primary/20 dark:text-primary dark:border-primary/40";
  }
}
