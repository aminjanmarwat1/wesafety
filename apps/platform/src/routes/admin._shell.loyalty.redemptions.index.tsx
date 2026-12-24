import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  RedemptionsPage,
  type RedemptionsPageState,
} from "@/components/admin/loyalty/RedemptionsPage";
import { LOYALTY_PAGE_SIZES } from "@/components/admin/loyalty/loyaltyMeta";
import { previewScenario, type RawSearch } from "@/lib/adminSearch";
import { parseDateRangeSearch, type DateRangePreset } from "@/lib/dateRange";
import { REDEMPTION_STATUSES, type RedemptionStatus } from "@/api/loyalty";

interface RedemptionsSearch {
  q?: string | undefined;
  status?: RedemptionStatus | undefined;
  reward?: string | undefined;
  delivery?: "digital" | "physical" | undefined;
  date?: Exclude<DateRangePreset, "all"> | undefined;
  from?: string | undefined;
  to?: string | undefined;
  sort?: "points" | undefined;
  dir?: "asc" | "desc" | undefined;
  page?: number | undefined;
  size?: number | undefined;
  /** The redemption open in the drawer. */
  rdm?: string | undefined;
  mock?: "empty" | "error" | undefined;
}

const DEFAULT_SIZE = LOYALTY_PAGE_SIZES[0];
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

export const Route = createFileRoute("/admin/_shell/loyalty/redemptions/")({
  head: () => ({ meta: [{ title: "Redemptions — TST Partner Admin" }] }),
  // Filters and the open redemption live in the URL so the sidebar can link to ?status=pending.
  validateSearch: (search: RawSearch): RedemptionsSearch => {
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    return {
      q: str(search["q"]),
      status: REDEMPTION_STATUSES.find((s) => s === search["status"]),
      reward: str(search["reward"]),
      delivery:
        search["delivery"] === "digital" || search["delivery"] === "physical"
          ? search["delivery"]
          : undefined,
      ...parseDateRangeSearch(search),
      sort: search["sort"] === "points" ? "points" : undefined,
      dir: search["dir"] === "asc" || search["dir"] === "desc" ? search["dir"] : undefined,
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size:
        (LOYALTY_PAGE_SIZES as readonly number[]).includes(size) && size !== DEFAULT_SIZE
          ? size
          : undefined,
      rdm: str(search["rdm"]),
      mock: previewScenario(search["mock"]),
    };
  },
  component: RedemptionsRoute,
});

function toState(s: RedemptionsSearch): RedemptionsPageState {
  return {
    search: s.q ?? "",
    status: s.status ?? "all",
    rewardId: s.reward ?? "all",
    fulfilment: s.delivery ?? "all",
    date: { preset: s.date ?? "all", from: s.from, to: s.to },
    sort: s.sort ?? "date",
    dir: s.dir ?? "desc",
    page: s.page ?? 1,
    pageSize: s.size ?? DEFAULT_SIZE,
  };
}

function RedemptionsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<RedemptionsPageState>) =>
      navigate({
        search: (prev) => {
          const s = { ...toState(prev), ...patch, page: "page" in patch ? (patch.page ?? 1) : 1 };
          const date = s.date.preset === "all" ? undefined : s.date.preset;
          return {
            mock: prev.mock,
            q: s.search.trim() || undefined,
            status: s.status === "all" ? undefined : s.status,
            reward: s.rewardId === "all" ? undefined : s.rewardId,
            delivery: s.fulfilment === "all" ? undefined : s.fulfilment,
            date,
            from: date === "custom" ? s.date.from : undefined,
            to: date === "custom" ? s.date.to : undefined,
            sort: s.sort === "date" ? undefined : s.sort,
            dir: s.dir === "desc" ? undefined : s.dir,
            page: s.page > 1 ? s.page : undefined,
            size: s.pageSize === DEFAULT_SIZE ? undefined : s.pageSize,
          };
        },
        replace: true,
      }),
    [navigate],
  );
  // Reset keeps the status tab (it's how the sidebar views work).
  const onReset = useCallback(
    () =>
      navigate({
        search: (prev) => ({ mock: prev.mock, size: prev.size, status: prev.status }),
        replace: true,
      }),
    [navigate],
  );
  const onSelect = useCallback(
    (id: string | null) =>
      navigate({ search: (prev) => ({ ...prev, rdm: id ?? undefined }), replace: true }),
    [navigate],
  );
  return (
    <RedemptionsPage
      state={toState(search)}
      selectedId={search.rdm ?? null}
      onChange={onChange}
      onReset={onReset}
      onSelect={onSelect}
    />
  );
}
