import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  AdminActivityPage,
  type ActivityPageState,
} from "@/components/admin/activity/AdminActivityPage";
import { ACTIVITY_TYPES, PAGE_SIZES } from "@/components/admin/activity/activityMeta";
import {
  parseRangeSearch,
  rangeToSearch,
  searchToRange,
  type RangeSearch,
  type RawSearch,
} from "@/lib/adminSearch";
import type {
  AdminActivityStatus,
  AdminActivityType,
} from "@/components/admin/activity/activityTypes";

interface ActivitySearch extends RangeSearch {
  q?: string | undefined;
  type?: AdminActivityType | undefined;
  user?: string | undefined;
  status?: AdminActivityStatus | undefined;
  view?: "table" | undefined;
  page?: number | undefined;
  size?: number | undefined;
}

const STATUSES: AdminActivityStatus[] = ["completed", "pending", "failed"];
const DEFAULT_PAGE_SIZE = PAGE_SIZES[0];

export const Route = createFileRoute("/admin/_shell/dashboard/activity")({
  head: () => ({
    meta: [
      { title: "Activity — TST Partner Admin" },
      {
        name: "description",
        content: "Track student, course, sales and team activity across your operations.",
      },
    ],
  }),
  // Every filter lives in the URL so a filtered view can be bookmarked or shared.
  validateSearch: (search: RawSearch): ActivitySearch => {
    const { q, type, user, status, view } = search;
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    return {
      ...parseRangeSearch(search),
      q: typeof q === "string" && q.trim() ? q : undefined,
      type:
        typeof type === "string" && Object.hasOwn(ACTIVITY_TYPES, type)
          ? (type as AdminActivityType)
          : undefined,
      user: typeof user === "string" && user ? user : undefined,
      status: STATUSES.find((value) => value === status),
      view: view === "table" ? "table" : undefined,
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size:
        (PAGE_SIZES as readonly number[]).includes(size) && size !== DEFAULT_PAGE_SIZE
          ? size
          : undefined,
    };
  },
  component: AdminActivityRoute,
});

function toState(search: ActivitySearch): ActivityPageState {
  return {
    search: search.q ?? "",
    type: search.type ?? "all",
    user: search.user ?? "all",
    status: search.status ?? "all",
    range: searchToRange(search),
    view: search.view ?? "timeline",
    page: search.page ?? 1,
    pageSize: search.size ?? DEFAULT_PAGE_SIZE,
  };
}

function toSearch(state: ActivityPageState, mock: ActivitySearch["mock"]): ActivitySearch {
  return {
    mock,
    ...rangeToSearch(state.range),
    q: state.search.trim() || undefined,
    type: state.type === "all" ? undefined : state.type,
    user: state.user === "all" ? undefined : state.user,
    status: state.status === "all" ? undefined : state.status,
    view: state.view === "table" ? "table" : undefined,
    page: state.page > 1 ? state.page : undefined,
    size: state.pageSize === DEFAULT_PAGE_SIZE ? undefined : state.pageSize,
  };
}

function AdminActivityRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  const handleChange = useCallback(
    (patch: Partial<ActivityPageState>) => {
      navigate({
        search: (prev) => {
          const current = toState(prev);
          // Changing what's shown (anything but the page itself) starts again at page 1.
          const page = "page" in patch ? (patch.page ?? 1) : "view" in patch ? current.page : 1;
          return toSearch({ ...current, ...patch, page }, prev.mock);
        },
        replace: true,
      });
    },
    [navigate],
  );

  const handleReset = useCallback(() => {
    navigate({
      search: (prev) => ({ mock: prev.mock, view: prev.view, size: prev.size }),
      replace: true,
    });
  }, [navigate]);

  return (
    <AdminActivityPage state={toState(search)} onChange={handleChange} onReset={handleReset} />
  );
}
