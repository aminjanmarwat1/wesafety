import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  PAYOUT_STATUSES,
  type PayoutMethod,
  type PayoutSort,
  type PayoutStatus,
} from "@/api/payouts";
import { PayoutsListPage, type PayoutsPageState } from "@/components/admin/payouts/PayoutsListPage";
import { PAYOUT_PAGE_SIZES, type PayoutDatePreset } from "@/components/admin/payouts/payoutMeta";
import type { RawSearch } from "@/lib/adminSearch";

interface PayoutsSearch {
  q?: string | undefined;
  status?: PayoutStatus | undefined;
  method?: PayoutMethod | undefined;
  date?: Exclude<PayoutDatePreset, "all"> | undefined;
  sort?: Exclude<PayoutSort, "requested"> | undefined;
  dir?: "asc" | "desc" | undefined;
  page?: number | undefined;
  size?: number | undefined;
}

const METHODS: PayoutMethod[] = ["bank_transfer", "jazzcash", "easypaisa"];
const DATES: Exclude<PayoutDatePreset, "all">[] = ["30d", "90d", "12m"];
const SORTS: Exclude<PayoutSort, "requested">[] = ["amount", "updated", "status", "affiliate"];
const DEFAULT_SIZE = PAYOUT_PAGE_SIZES[0];

export const Route = createFileRoute("/admin/_shell/payouts/")({
  head: () => ({
    meta: [
      { title: "Payouts — TST Partner Admin" },
      { name: "description", content: "Review, approve and send affiliate payouts." },
    ],
  }),
  // Filters live in the URL so the sidebar can link to e.g. ?status=pending.
  validateSearch: (search: RawSearch): PayoutsSearch => {
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    const q = search["q"];
    return {
      q: typeof q === "string" && q.trim() ? q : undefined,
      status: PAYOUT_STATUSES.find((s) => s === search["status"]),
      method: METHODS.find((m) => m === search["method"]),
      date: DATES.find((d) => d === search["date"]),
      sort: SORTS.find((s) => s === search["sort"]),
      dir: search["dir"] === "asc" || search["dir"] === "desc" ? search["dir"] : undefined,
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size:
        (PAYOUT_PAGE_SIZES as readonly number[]).includes(size) && size !== DEFAULT_SIZE
          ? size
          : undefined,
    };
  },
  component: PayoutsRoute,
});

function toState(s: PayoutsSearch): PayoutsPageState {
  return {
    search: s.q ?? "",
    status: s.status ?? "all",
    method: s.method ?? "all",
    date: s.date ?? "all",
    sort: s.sort ?? "requested",
    dir: s.dir ?? "desc",
    page: s.page ?? 1,
    pageSize: s.size ?? DEFAULT_SIZE,
  };
}

function toSearch(state: PayoutsPageState): PayoutsSearch {
  return {
    q: state.search.trim() || undefined,
    status: state.status === "all" ? undefined : state.status,
    method: state.method === "all" ? undefined : state.method,
    date: state.date === "all" ? undefined : state.date,
    sort: state.sort === "requested" ? undefined : state.sort,
    dir: state.dir === "desc" ? undefined : state.dir,
    page: state.page > 1 ? state.page : undefined,
    size: state.pageSize === DEFAULT_SIZE ? undefined : state.pageSize,
  };
}

function PayoutsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const handleChange = useCallback(
    (patch: Partial<PayoutsPageState>) => {
      navigate({
        search: (prev) => {
          const current = toState(prev);
          const page = "page" in patch ? (patch.page ?? 1) : 1;
          return toSearch({ ...current, ...patch, page });
        },
        replace: true,
      });
    },
    [navigate],
  );
  // Reset clears filters but keeps the status tab (it's how the sidebar views work).
  const handleReset = useCallback(() => {
    navigate({
      search: (prev) => ({ size: prev.size, status: prev.status }),
      replace: true,
    });
  }, [navigate]);
  return <PayoutsListPage state={toState(search)} onChange={handleChange} onReset={handleReset} />;
}
