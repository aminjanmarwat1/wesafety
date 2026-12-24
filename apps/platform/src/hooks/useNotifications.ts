import { useMemo } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  notificationsApi,
  type AppNotification,
  type NotificationQuery,
} from "@/api/notifications";

/**
 * Every portal reads and changes its notifications only through these hooks. The unread count is
 * polled (no websockets) and refreshed after every change; the server is always the source of truth.
 */

const KEY = "notifications";
const POLL_MS = 60_000;

function view<T>(result: {
  data: T | undefined;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  refetch: () => unknown;
}) {
  return {
    data: result.data,
    loading: result.isPending,
    error: result.isError,
    refreshing: result.isFetching && !result.isPending,
    refetch: () => void result.refetch(),
  };
}

export function useNotificationList(query: NotificationQuery, enabled = true) {
  return view(
    useQuery({
      queryKey: [KEY, "list", query],
      queryFn: () => notificationsApi.list(query),
      placeholderData: keepPreviousData,
      enabled,
      retry: false,
    }),
  );
}

/** Shared by the bells and the sound alert, so they read one cache entry and one poll. */
export const notificationSummaryQuery = (latest = 0) => ({
  queryKey: [KEY, "summary", latest],
  queryFn: () => notificationsApi.summary(latest),
  refetchInterval: POLL_MS,
  retry: false,
});

/** The bell: unread count (+ the latest few), refreshed every minute. */
export function useNotificationSummary(latest = 0) {
  return view(useQuery(notificationSummaryQuery(latest)));
}

export function useUnreadNotificationCount() {
  const q = useNotificationSummary(0);
  return { ...q, data: q.data?.unreadCount };
}

export function useNotificationItem(id: string | null) {
  return view(
    useQuery({
      queryKey: [KEY, "item", id],
      queryFn: () => notificationsApi.get(id!),
      enabled: id !== null,
      retry: false,
    }),
  );
}

/**
 * Read / unread, read-all, delete and undo. The visible lists are updated straight away, then
 * every notification query is refetched from the server.
 */
export function useNotificationActions() {
  const queryClient = useQueryClient();
  return useMemo(() => {
    const patch = (fn: (n: AppNotification) => AppNotification | null) => {
      queryClient.setQueriesData<{ items: AppNotification[] } | undefined>(
        { queryKey: [KEY, "list"] },
        (old) =>
          old
            ? {
                ...old,
                items: old.items.map(fn).filter((n): n is AppNotification => n !== null),
              }
            : old,
      );
    };
    async function run<R>(request: Promise<R>): Promise<R> {
      try {
        return await request;
      } finally {
        await queryClient.invalidateQueries({ queryKey: [KEY], refetchType: "all" });
      }
    }
    return {
      setRead: (ids: string[], read = true) => {
        const set = new Set(ids);
        patch((n) => (set.has(n.id) ? { ...n, isRead: read } : n));
        return run(
          ids.length === 1
            ? notificationsApi
                .setRead(ids[0]!, read)
                .then((r) => ({ changed: 1, unreadCount: r.unreadCount }))
            : notificationsApi.setReadMany(ids, read),
        );
      },
      markAllRead: (query: Omit<NotificationQuery, "page" | "pageSize"> = {}) => {
        patch((n) =>
          query.tab && query.tab !== "all" && query.tab !== "unread" && n.category !== query.tab
            ? n
            : { ...n, isRead: true },
        );
        return run(notificationsApi.markAllRead(query));
      },
      remove: (ids: string[]) => {
        const set = new Set(ids);
        patch((n) => (set.has(n.id) ? null : n));
        return run(notificationsApi.remove(ids));
      },
      restore: (ids: string[]) => run(notificationsApi.restore(ids)),
    };
  }, [queryClient]);
}

/** Settings → Notifications: stored on the server, per user. */
export function useNotificationPreferences<T>(enabled = true) {
  return view(
    useQuery({
      queryKey: [KEY, "preferences"],
      queryFn: () => notificationsApi.preferences<T>(),
      enabled,
      retry: false,
    }),
  );
}

export function useSaveNotificationPreferences() {
  const queryClient = useQueryClient();
  return useMemo(
    () =>
      async <T>(preferences: T) => {
        const saved = await notificationsApi.savePreferences<T>(preferences);
        queryClient.setQueryData([KEY, "preferences"], saved);
        return saved;
      },
    [queryClient],
  );
}
