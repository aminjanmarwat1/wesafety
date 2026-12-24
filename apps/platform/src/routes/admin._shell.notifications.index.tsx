import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  NotificationCenterPage,
  type NotificationPageState,
} from "@/components/admin/notifications/NotificationCenterPage";
import { NOTIFICATION_PAGE_SIZE } from "@/components/admin/notifications/notificationMeta";
import type { RawSearch } from "@/lib/adminSearch";
import {
  NOTIFICATION_TABS,
  type NotificationDate,
  type NotificationPriority,
  type NotificationTab,
} from "@/components/admin/notifications/notificationTypes";

interface NotificationsSearch {
  tab?: Exclude<NotificationTab, "all"> | undefined;
  q?: string | undefined;
  priority?: NotificationPriority | undefined;
  date?: Exclude<NotificationDate, "all"> | undefined;
  page?: number | undefined;
  /** The notification open in the drawer. */
  n?: string | undefined;
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

export const Route = createFileRoute("/admin/_shell/notifications/")({
  head: () => ({ meta: [{ title: "Notifications — TST Partner Admin" }] }),
  validateSearch: (search: RawSearch): NotificationsSearch => {
    const page = Number(search["page"]);
    return {
      tab: NOTIFICATION_TABS.find(
        (t): t is Exclude<NotificationTab, "all"> => t === search["tab"] && t !== "all",
      ),
      q: str(search["q"]),
      priority:
        search["priority"] === "high" || search["priority"] === "normal"
          ? search["priority"]
          : undefined,
      date:
        search["date"] === "today" || search["date"] === "7d" || search["date"] === "30d"
          ? search["date"]
          : undefined,
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      n: str(search["n"]),
    };
  },
  component: NotificationsRoute,
});

function toState(s: NotificationsSearch): NotificationPageState {
  return {
    tab: s.tab ?? "all",
    search: s.q ?? "",
    priority: s.priority ?? "all",
    date: s.date ?? "all",
    page: s.page ?? 1,
    pageSize: NOTIFICATION_PAGE_SIZE,
  };
}

function NotificationsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<NotificationPageState>) =>
      navigate({
        search: (prev) => {
          const s = { ...toState(prev), ...patch, page: "page" in patch ? (patch.page ?? 1) : 1 };
          return {
            n: prev.n,
            tab: s.tab === "all" ? undefined : s.tab,
            q: s.search.trim() || undefined,
            priority: s.priority === "all" ? undefined : s.priority,
            date: s.date === "all" ? undefined : s.date,
            page: s.page > 1 ? s.page : undefined,
          };
        },
        replace: true,
      }),
    [navigate],
  );
  const onReset = useCallback(
    () => navigate({ search: (prev) => ({ tab: prev.tab }), replace: true }),
    [navigate],
  );
  const onSelect = useCallback(
    (id: string | null) =>
      navigate({ search: (prev) => ({ ...prev, n: id ?? undefined }), replace: true }),
    [navigate],
  );
  return (
    <NotificationCenterPage
      state={toState(search)}
      selectedId={search.n ?? null}
      onChange={onChange}
      onReset={onReset}
      onSelect={onSelect}
    />
  );
}
