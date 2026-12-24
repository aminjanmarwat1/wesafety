import type { LucideIcon } from "lucide-react";
import {
  BookOpen,
  ClipboardList,
  Coins,
  Cpu,
  GraduationCap,
  Handshake,
  Link2,
  Megaphone,
  ShieldCheck,
  ShoppingCart,
} from "lucide-react";
import type { AdminActivityType } from "@/components/admin/activity/activityTypes";

export const PAGE_SIZES = [10, 25, 50] as const;

// Same palette as the Super Admin activity log so both logs read alike.
export const ACTIVITY_TYPES: Record<
  AdminActivityType,
  { label: string; icon: LucideIcon; badge: string }
> = {
  student: {
    label: "Student",
    icon: GraduationCap,
    badge:
      "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800",
  },
  course: {
    label: "Course",
    icon: BookOpen,
    badge:
      "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800",
  },
  order: {
    label: "Order",
    icon: ShoppingCart,
    badge:
      "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800",
  },
  enrollment: {
    label: "Enrollment",
    icon: ClipboardList,
    badge:
      "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800",
  },
  affiliate: {
    label: "Affiliate",
    icon: Megaphone,
    badge:
      "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800",
  },
  referral: {
    label: "Referral",
    icon: Link2,
    badge:
      "bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-800",
  },
  sales: {
    label: "Sales",
    icon: Handshake,
    badge:
      "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800",
  },
  commission: {
    label: "Commission",
    icon: Coins,
    badge:
      "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800",
  },
  system: {
    label: "System",
    icon: Cpu,
    badge:
      "bg-slate-50 text-slate-700 border-slate-200 dark:bg-slate-900/40 dark:text-slate-300 dark:border-slate-800",
  },
  admin: {
    label: "Admin",
    icon: ShieldCheck,
    badge:
      "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800",
  },
};

export function formatActivityTime(iso: string) {
  return new Date(iso).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatClockTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

export function formatRelative(iso: string) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  const days = Math.floor(minutes / 1440);
  return days === 1 ? "Yesterday" : `${days} days ago`;
}

/** "Today", "Yesterday" or e.g. "Monday, 21 Sep" — used to group the timeline. */
export function dayHeading(iso: string) {
  const date = new Date(iso);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - day.getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" });
}
