import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { NotificationsPage } from "@/components/student/notifications/NotificationsPage";
import {
  NOTIFICATION_TABS,
  type NotificationTab,
} from "@/components/student/notifications/notificationMeta";
import type { RawSearch } from "@/lib/adminSearch";

interface NotificationsSearch {
  tab?: Exclude<NotificationTab, "all"> | undefined;
}

export const Route = createFileRoute("/student/_shell/notifications")({
  head: () => ({ meta: [{ title: "Notifications — TST Learner Portal" }] }),
  validateSearch: (search: RawSearch): NotificationsSearch => ({
    tab: NOTIFICATION_TABS.find(
      (t): t is Exclude<NotificationTab, "all"> => t !== "all" && t === search["tab"],
    ),
  }),
  component: NotificationsRoute,
});

function NotificationsRoute() {
  const { tab } = Route.useSearch();
  const navigate = Route.useNavigate();
  const onTab = useCallback(
    (t: NotificationTab) =>
      void navigate({ search: { tab: t === "all" ? undefined : t }, replace: true }),
    [navigate],
  );
  return <NotificationsPage tab={tab ?? "all"} onTab={onTab} />;
}
