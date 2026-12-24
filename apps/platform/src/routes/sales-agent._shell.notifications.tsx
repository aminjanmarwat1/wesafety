import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  NOTIFICATION_TABS,
  type NotificationTab,
} from "@/components/sales-agent/notifications/notificationMeta";
import { NotificationsPage } from "@/components/sales-agent/notifications/NotificationsPage";
import type { RawSearch } from "@/lib/adminSearch";

interface NotificationsSearch {
  /** Open tab; All when absent. */
  tab?: Exclude<NotificationTab, "all"> | undefined;
}

export const Route = createFileRoute("/sales-agent/_shell/notifications")({
  head: () => ({
    meta: [
      { title: "Notifications — TST Sales Agent Portal" },
      { name: "description", content: "Updates on your leads, sales, commissions and payouts." },
    ],
  }),
  validateSearch: (search: RawSearch): NotificationsSearch => ({
    tab: NOTIFICATION_TABS.map((t) => t.value).find(
      (t): t is Exclude<NotificationTab, "all"> => t === search["tab"] && t !== "all",
    ),
  }),
  component: NotificationsRoute,
});

function NotificationsRoute() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const onTab = useCallback(
    (tab: NotificationTab) =>
      void navigate({ search: { tab: tab === "all" ? undefined : tab }, replace: true }),
    [navigate],
  );
  return <NotificationsPage tab={s.tab ?? "all"} onTab={onTab} />;
}
