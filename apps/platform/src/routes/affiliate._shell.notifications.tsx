import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { NotificationsPage } from "@/components/affiliate/notifications/NotificationsPage";
import type { RawSearch } from "@/lib/adminSearch";
import type {
  NotificationTab,
  NotificationsQuery,
} from "@/components/affiliate/notifications/notificationMeta";

interface NotificationsSearch {
  tab?: Exclude<NotificationTab, "all"> | undefined;
  page?: number | undefined;
  size?: 50 | undefined;
}

const TABS: Exclude<NotificationTab, "all">[] = [
  "unread",
  "commissions",
  "referrals",
  "payouts",
  "system",
];

export const Route = createFileRoute("/affiliate/_shell/notifications")({
  head: () => ({
    meta: [
      { title: "Notifications — TST Affiliate Partner Portal" },
      { name: "description", content: "Stay updated with your affiliate activity." },
    ],
  }),
  validateSearch: (search: RawSearch): NotificationsSearch => {
    const page = Number(search["page"]);
    return {
      tab: TABS.find((t) => t === search["tab"]),
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size: Number(search["size"]) === 50 ? 50 : undefined,
    };
  },
  component: NotificationsRoute,
});

function NotificationsRoute() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const state: NotificationsQuery = {
    tab: s.tab ?? "all",
    page: s.page ?? 1,
    pageSize: s.size ?? 20,
  };
  const onChange = useCallback(
    (patch: Partial<NotificationsQuery>) =>
      void navigate({
        search: (prev) => {
          const next: NotificationsQuery = {
            tab: prev.tab ?? "all",
            page: prev.page ?? 1,
            pageSize: prev.size ?? 20,
            ...patch,
          };
          const page = "page" in patch ? next.page : 1;
          return {
            tab: next.tab === "all" ? undefined : next.tab,
            page: page > 1 ? page : undefined,
            size: next.pageSize === 50 ? 50 : undefined,
          };
        },
        replace: true,
      }),
    [navigate],
  );
  return <NotificationsPage state={state} onChange={onChange} />;
}
