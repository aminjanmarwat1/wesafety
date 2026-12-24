import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  ReferralsListPage,
  type ReferralDate,
  type ReferralStatusFilter,
  type ReferralsPageState,
} from "@/components/admin/referrals/ReferralsListPage";
import type { ReferralSort } from "@/components/admin/referrals/ReferralsTable";
import { REFERRAL_PAGE_SIZES } from "@/components/admin/referrals/referralMeta";
import type { ApiReferralSource } from "@/api/referrals";
import { previewScenario, type RawSearch } from "@/lib/adminSearch";
import { REFERRAL_STAGES } from "@/lib/referralMeta";

interface ReferralsSearch {
  q?: string | undefined;
  status?: Exclude<ReferralStatusFilter, "all"> | undefined;
  source?: ApiReferralSource | undefined;
  /** AFF-0001 */
  affiliate?: string | undefined;
  date?: Exclude<ReferralDate, "all"> | undefined;
  sort?: Exclude<ReferralSort, "date"> | undefined;
  dir?: "asc" | "desc" | undefined;
  page?: number | undefined;
  size?: number | undefined;
  /** Preview only: `?mock=empty` or `?mock=error` shows those states. */
  mock?: "empty" | "error" | undefined;
}

const STATUSES: Exclude<ReferralStatusFilter, "all">[] = [
  "pending",
  "learners",
  ...REFERRAL_STAGES,
];
const DATES: Exclude<ReferralDate, "all">[] = ["30d", "90d", "12m"];
const SORTS: Exclude<ReferralSort, "date">[] = ["status", "student", "affiliate", "revenue"];
const DEFAULT_SIZE = REFERRAL_PAGE_SIZES[0];

export const Route = createFileRoute("/admin/_shell/referrals/")({
  head: () => ({
    meta: [
      { title: "Referrals — TST Partner Admin" },
      {
        name: "description",
        content: "Visitors and learners referred by affiliates, from first click to paid order.",
      },
    ],
  }),
  // Filters live in the URL so the sidebar can link to e.g. ?status=pending.
  validateSearch: (search: RawSearch): ReferralsSearch => {
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    const q = search["q"];
    const affiliate = search["affiliate"];
    return {
      q: typeof q === "string" && q.trim() ? q : undefined,
      status: STATUSES.find((s) => s === search["status"]),
      source:
        search["source"] === "link" || search["source"] === "code" || search["source"] === "manual"
          ? search["source"]
          : undefined,
      affiliate:
        typeof affiliate === "string" && /^AFF-\d+$/.test(affiliate) ? affiliate : undefined,
      date: DATES.find((d) => d === search["date"]),
      sort: SORTS.find((s) => s === search["sort"]),
      dir: search["dir"] === "asc" || search["dir"] === "desc" ? search["dir"] : undefined,
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size:
        (REFERRAL_PAGE_SIZES as readonly number[]).includes(size) && size !== DEFAULT_SIZE
          ? size
          : undefined,
      mock: previewScenario(search["mock"]),
    };
  },
  component: ReferralsRoute,
});

function toState(search: ReferralsSearch): ReferralsPageState {
  return {
    search: search.q ?? "",
    status: search.status ?? "all",
    source: search.source ?? "all",
    affiliate: search.affiliate ?? "all",
    date: search.date ?? "all",
    sort: search.sort ?? "date",
    dir: search.dir ?? "desc",
    page: search.page ?? 1,
    pageSize: search.size ?? DEFAULT_SIZE,
  };
}

function toSearch(state: ReferralsPageState, mock: ReferralsSearch["mock"]): ReferralsSearch {
  return {
    mock,
    q: state.search.trim() || undefined,
    status: state.status === "all" ? undefined : state.status,
    source: state.source === "all" ? undefined : state.source,
    affiliate: state.affiliate === "all" ? undefined : state.affiliate,
    date: state.date === "all" ? undefined : state.date,
    sort: state.sort === "date" ? undefined : state.sort,
    dir: state.dir === "desc" ? undefined : state.dir,
    page: state.page > 1 ? state.page : undefined,
    size: state.pageSize === DEFAULT_SIZE ? undefined : state.pageSize,
  };
}

function ReferralsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  const handleChange = useCallback(
    (patch: Partial<ReferralsPageState>) => {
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

  // Reset first clears everything but the status, so a sidebar view (e.g. Pending Referrals)
  // stays on that view; when the status is the only filter left, Reset clears it too.
  const handleReset = useCallback(() => {
    navigate({
      search: (prev) => {
        const others = prev.q || prev.source || prev.affiliate || prev.date;
        return { mock: prev.mock, size: prev.size, status: others ? prev.status : undefined };
      },
      replace: true,
    });
  }, [navigate]);

  return (
    <ReferralsListPage
      state={toState(search)}
      scenario={search.mock ?? "default"}
      onChange={handleChange}
      onReset={handleReset}
    />
  );
}
