import { useMemo } from "react";
import {
  toAffiliateNotification,
  type NotificationTab,
  type NotificationsPage,
  type NotificationsQuery,
} from "@/components/affiliate/notifications/notificationMeta";
import type {
  AffiliateNotificationPrefs,
  AffiliateSettingsView,
} from "@/components/affiliate/settings/settingsMeta";
import {
  useNotificationActions,
  useNotificationList,
  useNotificationPreferences,
  useSaveNotificationPreferences,
  useUnreadNotificationCount,
} from "./useNotifications";

/**
 * Settings: the notification preferences stored on the server. Security comes from the shared
 * account hooks; the other sections show the platform's fixed values.
 */
export function useAffiliateSettings() {
  const prefs = useNotificationPreferences<AffiliateNotificationPrefs>();
  const data = useMemo<AffiliateSettingsView | undefined>(
    () =>
      prefs.data
        ? { notifications: prefs.data.preferences, emailDelivery: prefs.data.emailDelivery }
        : undefined,
    [prefs.data],
  );
  return { ...prefs, data };
}

/** The affiliate's own notifications (real, from the API), in the portal's shape. */
export function useNotifications(query: NotificationsQuery) {
  const q = useNotificationList({ tab: query.tab, page: query.page, pageSize: query.pageSize });
  const data = useMemo<NotificationsPage | undefined>(() => {
    if (!q.data) return undefined;
    const counts = {} as Record<NotificationTab, number>;
    const unread = {} as Record<NotificationTab, number>;
    for (const [tab, c] of Object.entries(q.data.counts)) {
      counts[tab as NotificationTab] = c.total;
      unread[tab as NotificationTab] = c.unread;
    }
    return { rows: q.data.items.map(toAffiliateNotification), total: q.data.total, counts, unread };
  }, [q.data]);
  return { ...q, fetching: q.refreshing || q.loading, data };
}

/** Unread count for the header bell and sidebar badge (from the server, polled). */
export function useUnreadNotifications() {
  const q = useUnreadNotificationCount();
  return { ...q, fetching: q.refreshing };
}

export function useAffiliateMutations() {
  const notes = useNotificationActions();
  const savePrefs = useSaveNotificationPreferences();
  return useMemo(() => {
    return {
      /** Notification preferences (the only affiliate settings stored on the server). */
      saveSettings: (value: AffiliateNotificationPrefs) => savePrefs(value).then(() => true),
      setNotificationRead: (id: string, read: boolean) =>
        notes.setRead([id], read).then(() => true),
      markAllNotificationsRead: (tab: NotificationTab) =>
        notes.markAllRead({ tab }).then((r) => r.changed),
      deleteNotification: (id: string) => notes.remove([id]).then(() => true),
      restoreNotification: (id: string) => notes.restore([id]).then(() => true),
    };
  }, [notes, savePrefs]);
}
