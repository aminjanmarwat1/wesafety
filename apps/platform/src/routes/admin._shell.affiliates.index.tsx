import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  AffiliatesListPage,
  type AffiliatesPageState,
} from "@/components/admin/affiliates/AffiliatesListPage";
import { AFFILIATE_PAGE_SIZES, PERIODS } from "@/components/admin/affiliates/affiliateMeta";
import { previewScenario, type RawSearch } from "@/lib/adminSearch";
import type {
  AffiliatePeriod as Period,
  AffiliateSort as AffiliateSortKey,
  ApiAffiliateStatus as AffiliateStatus,
} from "@/api/affiliates";

interface AffiliatesSearch {
  q?: string | undefined;
  status?: AffiliateStatus | undefined;
  period?: Exclude<Period, "all"> | undefined;
  sort?: AffiliateSortKey | undefined;
  dir?: "asc" | "desc" | undefined;
  page?: number | undefined;
  size?: number | undefined;
  /** Preview only: `?mock=empty` or `?mock=error` shows those states. */
  mock?: "empty" | "error" | undefined;
}

const STATUSES: AffiliateStatus[] = ["active", "pending", "suspended", "rejected", "inactive"];
const SORTS: AffiliateSortKey[] = [
  "name",
  "clicks",
  "leads",
  "signups",
  "conversions",
  "revenue",
  "status",
  "joined",
];
const DEFAULT_SORT: AffiliateSortKey = "revenue";
const DEFAULT_SIZE = AFFILIATE_PAGE_SIZES[0];
const defaultDir = (sort: AffiliateSortKey) => (sort === "name" ? "asc" : "desc");

export const Route = createFileRoute("/admin/_shell/affiliates/")({
  head: () => ({
    meta: [
      { title: "Affiliates — TST Partner Admin" },
      {
        name: "description",
        content: "Partners who refer students — their traffic, sales and commission.",
      },
    ],
  }),
  validateSearch: (search: RawSearch): AffiliatesSearch => {
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    const q = search["q"];
    return {
      q: typeof q === "string" && q.trim() ? q : undefined,
      status: STATUSES.find((s) => s === search["status"]),
      period: PERIODS.map((p) => p.id).find(
        (p): p is Exclude<Period, "all"> => p !== "all" && p === search["period"],
      ),
      sort: SORTS.find((s) => s === search["sort"] && s !== DEFAULT_SORT),
      dir: search["dir"] === "asc" || search["dir"] === "desc" ? search["dir"] : undefined,
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size:
        (AFFILIATE_PAGE_SIZES as readonly number[]).includes(size) && size !== DEFAULT_SIZE
          ? size
          : undefined,
      mock: previewScenario(search["mock"]),
    };
  },
  component: AffiliatesRoute,
});

function toState(search: AffiliatesSearch): AffiliatesPageState {
  const sort = search.sort ?? DEFAULT_SORT;
  return {
    search: search.q ?? "",
    status: search.status ?? "all",
    period: search.period ?? "all",
    sort,
    dir: search.dir ?? defaultDir(sort),
    page: search.page ?? 1,
    pageSize: search.size ?? DEFAULT_SIZE,
  };
}

function toSearch(state: AffiliatesPageState, mock: AffiliatesSearch["mock"]): AffiliatesSearch {
  return {
    mock,
    q: state.search.trim() || undefined,
    status: state.status === "all" ? undefined : state.status,
    period: state.period === "all" ? undefined : state.period,
    sort: state.sort === DEFAULT_SORT ? undefined : state.sort,
    dir: state.dir === defaultDir(state.sort) ? undefined : state.dir,
    page: state.page > 1 ? state.page : undefined,
    size: state.pageSize === DEFAULT_SIZE ? undefined : state.pageSize,
  };
}

function AffiliatesRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  const handleChange = useCallback(
    (patch: Partial<AffiliatesPageState>) => {
      navigate({
        search: (prev) => {
          const current = toState(prev);
          const page = "page" in patch ? (patch.page ?? 1) : 1;
          return toSearch({ ...current, ...patch, page }, prev.mock);
        },
        replace: true,
      });
    },
    [navigate],
  );

  const handleReset = useCallback(() => {
    navigate({ search: (prev) => ({ mock: prev.mock, size: prev.size }), replace: true });
  }, [navigate]);

  return (
    <AffiliatesListPage
      state={toState(search)}
      scenario={search.mock ?? "default"}
      onChange={handleChange}
      onReset={handleReset}
    />
  );
}
