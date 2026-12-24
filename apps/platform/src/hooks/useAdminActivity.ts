import { useMemo } from "react";
import {
  FROM_ADMIN,
  toAdminActivity,
  type ActivityPage,
  type ActivityQuery,
} from "@/components/admin/activity/activityTypes";
import { useActivity } from "./useActivity";

/** The Admin activity center reads the real audit trail only through this hook. */
export function useAdminActivity(query: ActivityQuery) {
  const q = useActivity({
    search: query.search,
    type: query.type === "all" ? "all" : FROM_ADMIN[query.type],
    user: query.user,
    status: query.status,
    range: query.range.preset,
    from: query.range.from,
    to: query.range.to,
    page: query.page,
    pageSize: query.pageSize,
  });
  const data = useMemo<ActivityPage | undefined>(
    () =>
      q.data && {
        items: q.data.items.map(toAdminActivity),
        total: q.data.total,
        page: q.data.page,
        pageCount: q.data.totalPages,
        stats: {
          total: q.data.stats.total,
          today: q.data.stats.today,
          important: q.data.stats.important,
          failed: q.data.stats.failed,
        },
        users: q.data.users,
      },
    [q.data],
  );
  return { ...q, data };
}
