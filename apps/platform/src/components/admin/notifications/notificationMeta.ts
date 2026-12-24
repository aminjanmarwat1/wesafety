import type {
  NotificationCategory,
  NotificationDate,
  NotificationTab,
} from "@/components/admin/notifications/notificationTypes";

export const TAB_LABEL: Record<NotificationTab, string> = {
  all: "All",
  unread: "Unread",
  system: "System",
  orders: "Orders",
  students: "Students",
  affiliates: "Affiliates",
  financial: "Financial",
};

export const CATEGORY_LABEL: Record<NotificationCategory, string> = {
  system: "System",
  orders: "Orders",
  students: "Students",
  affiliates: "Affiliates",
  financial: "Financial",
};

export const DATE_OPTIONS: { id: NotificationDate; label: string }[] = [
  { id: "all", label: "Any time" },
  { id: "today", label: "Today" },
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
];

export const NOTIFICATION_PAGE_SIZE = 20;

/** "Just now", "12 min ago", "3 h ago", "Yesterday", "4 days ago", then the date. */
export function relativeTime(value: string, now = Date.now()) {
  const diff = Math.max(0, now - new Date(value).getTime());
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "Just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  if (d === 1) return "Yesterday";
  if (d < 7) return `${d} days ago`;
  return new Date(value).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

export const fullTime = (value: string) =>
  new Date(value).toLocaleString("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Group heading for the day a notification arrived. */
export function dayGroup(value: string, now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const t = new Date(value).getTime();
  if (t >= start) return "Today";
  if (t >= start - 86_400_000) return "Yesterday";
  if (t >= start - 6 * 86_400_000) return "Earlier this week";
  return new Date(value).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}
