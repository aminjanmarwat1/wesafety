import { useMemo } from "react";
import {
  toAdminNotification,
  type AdminNotification,
  type NotificationListResult,
  type NotificationQuery,
  type NotificationTab,
} from "@/components/admin/notifications/notificationTypes";
import {
  useNotificationActions,
  useNotificationItem,
  useNotificationList,
  useNotificationSummary as useSummary,
} from "./useNotifications";

/** Admin Notification Center hooks — real notifications, adapted to the Admin view. */

export function useNotifications(query: NotificationQuery) {
  const q = useNotificationList({
    tab: query.tab,
    search: query.search,
    priority: query.priority,
    date: query.date,
    page: query.page,
    pageSize: query.pageSize,
  });
  const data = useMemo<NotificationListResult | undefined>(
    () =>
      q.data && {
        items: q.data.items.map(toAdminNotification),
        total: q.data.total,
        page: q.data.page,
        pageCount: q.data.totalPages,
        counts: q.data.counts as Record<NotificationTab, { total: number; unread: number }>,
      },
    [q.data],
  );
  return { ...q, data };
}

/** For the header bell: unread count and the latest few. */
export function useNotificationSummary() {
  const q = useSummary(6);
  const data = useMemo(
    () => q.data && { unread: q.data.unreadCount, latest: q.data.latest.map(toAdminNotification) },
    [q.data],
  );
  return { ...q, data };
}

export function useNotification(id: string | null) {
  const q = useNotificationItem(id);
  return { ...q, data: q.data ? toAdminNotification(q.data) : q.data };
}

/** Every change refreshes the list, the header bell and any open drawer. */
export function useNotificationMutations() {
  const a = useNotificationActions();
  return useMemo(
    () => ({
      setRead: (ids: string[], read: boolean) => a.setRead(ids, read).then((r) => r.changed),
      markAllRead: (query: Omit<NotificationQuery, "page" | "pageSize">) =>
        a
          .markAllRead({
            tab: query.tab,
            search: query.search,
            priority: query.priority,
            date: query.date,
          })
          .then((r) => r.changed),
      /** Returns what was removed, so "Undo" can restore it. */
      remove: async (ids: string[]): Promise<AdminNotification[]> => {
        await a.remove(ids);
        return ids.map((id) => ({ id }) as AdminNotification);
      },
      restore: (items: AdminNotification[]) =>
        a.restore(items.map((n) => n.id)).then((r) => r.changed),
    }),
    [a],
  );
}
