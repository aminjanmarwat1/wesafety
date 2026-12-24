import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  PointsActivityPage,
  type ActivityPageState,
} from "@/components/admin/loyalty/PointsActivityPage";
import { LOYALTY_PAGE_SIZES } from "@/components/admin/loyalty/loyaltyMeta";
import { previewScenario, type RawSearch } from "@/lib/adminSearch";
import { parseDateRangeSearch, type DateRangePreset } from "@/lib/dateRange";
import {
  ACTIVITY_SOURCES,
  ACTIVITY_TYPES,
  TIER_NAMES,
  type ActivitySource,
  type ActivityType,
  type TierName,
} from "@/api/loyalty";

interface ActivitySearch {
  q?: string | undefined;
  type?: ActivityType | undefined;
  source?: ActivitySource | undefined;
  tier?: TierName | undefined;
  date?: Exclude<DateRangePreset, "all"> | undefined;
  from?: string | undefined;
  to?: string | undefined;
  sort?: "points" | undefined;
  dir?: "asc" | "desc" | undefined;
  page?: number | undefined;
  size?: number | undefined;
  mock?: "empty" | "error" | undefined;
}

const DEFAULT_SIZE = LOYALTY_PAGE_SIZES[0];

export const Route = createFileRoute("/admin/_shell/loyalty/points/activity")({
  head: () => ({ meta: [{ title: "Points activity — TST Partner Admin" }] }),
  validateSearch: (search: RawSearch): ActivitySearch => {
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    const q = search["q"];
    return {
      q: typeof q === "string" && q.trim() ? q : undefined,
      type: ACTIVITY_TYPES.find((t) => t === search["type"]),
      source: ACTIVITY_SOURCES.find((s) => s === search["source"]),
      tier: TIER_NAMES.find((t) => t === search["tier"]),
      ...parseDateRangeSearch(search),
      sort: search["sort"] === "points" ? "points" : undefined,
      dir: search["dir"] === "asc" || search["dir"] === "desc" ? search["dir"] : undefined,
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size:
        (LOYALTY_PAGE_SIZES as readonly number[]).includes(size) && size !== DEFAULT_SIZE
          ? size
          : undefined,
      mock: previewScenario(search["mock"]),
    };
  },
  component: ActivityRoute,
});

function toState(s: ActivitySearch): ActivityPageState {
  return {
    search: s.q ?? "",
    type: s.type ?? "all",
    source: s.source ?? "all",
    tier: s.tier ?? "all",
    date: { preset: s.date ?? "all", from: s.from, to: s.to },
    sort: s.sort ?? "date",
    dir: s.dir ?? "desc",
    page: s.page ?? 1,
    pageSize: s.size ?? DEFAULT_SIZE,
  };
}

function toSearch(state: ActivityPageState, mock: ActivitySearch["mock"]): ActivitySearch {
  const date = state.date.preset === "all" ? undefined : state.date.preset;
  return {
    mock,
    q: state.search.trim() || undefined,
    type: state.type === "all" ? undefined : state.type,
    source: state.source === "all" ? undefined : state.source,
    tier: state.tier === "all" ? undefined : state.tier,
    date,
    from: date === "custom" ? state.date.from : undefined,
    to: date === "custom" ? state.date.to : undefined,
    sort: state.sort === "date" ? undefined : state.sort,
    dir: state.dir === "desc" ? undefined : state.dir,
    page: state.page > 1 ? state.page : undefined,
    size: state.pageSize === DEFAULT_SIZE ? undefined : state.pageSize,
  };
}

function ActivityRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<ActivityPageState>) =>
      navigate({
        search: (prev) => {
          const page = "page" in patch ? (patch.page ?? 1) : 1;
          return toSearch({ ...toState(prev), ...patch, page }, prev.mock);
        },
        replace: true,
      }),
    [navigate],
  );
  const onReset = useCallback(
    () => navigate({ search: (prev) => ({ mock: prev.mock, size: prev.size }), replace: true }),
    [navigate],
  );
  return <PointsActivityPage state={toState(search)} onChange={onChange} onReset={onReset} />;
}
