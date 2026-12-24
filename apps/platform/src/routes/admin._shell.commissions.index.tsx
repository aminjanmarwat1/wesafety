import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  CommissionsListPage,
  type CommissionsPageState,
} from "@/components/admin/commissions/CommissionsListPage";
import {
  COMMISSION_PAGE_SIZES,
  COMMISSION_VIEWS,
  type DatePreset,
} from "@/components/admin/commissions/commissionMeta";
import type { ApiCommissionStatus, CommissionSort } from "@/api/commissions";
import type { RawSearch } from "@/lib/adminSearch";

interface CommissionsSearch {
  q?: string | undefined;
  status?: ApiCommissionStatus | undefined;
  /** AFF-0001 */
  affiliate?: string | undefined;
  /** Course code. */
  course?: string | undefined;
  /** Learner number. */
  student?: string | undefined;
  /** Order number. */
  order?: string | undefined;
  date?: Exclude<DatePreset, "all"> | undefined;
  sort?: Exclude<CommissionSort, "date"> | undefined;
  dir?: "asc" | "desc" | undefined;
  page?: number | undefined;
  size?: number | undefined;
}

const DATES: Exclude<DatePreset, "all">[] = ["30d", "90d", "12m"];
const SORTS: Exclude<CommissionSort, "date">[] = [
  "amount",
  "commission",
  "status",
  "affiliate",
  "available",
];
const DEFAULT_SIZE = COMMISSION_PAGE_SIZES[0];
const str = (v: unknown, re: RegExp) => (typeof v === "string" && re.test(v) ? v : undefined);

export const Route = createFileRoute("/admin/_shell/commissions/")({
  head: () => ({
    meta: [
      { title: "Commissions — TST Partner Admin" },
      { name: "description", content: "Affiliate commissions on paid, attributed orders." },
    ],
  }),
  // Filters live in the URL so the sidebar can link to e.g. ?status=pending.
  validateSearch: (search: RawSearch): CommissionsSearch => {
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    const q = search["q"];
    return {
      q: typeof q === "string" && q.trim() ? q : undefined,
      status: COMMISSION_VIEWS.find((s) => s === search["status"]),
      affiliate: str(search["affiliate"], /^AFF-\d+$/),
      course: str(search["course"], /^[a-z0-9-]{2,40}$/i),
      student: str(search["student"], /^STU-\d+$/i),
      order: str(search["order"], /^ORD-\d+$/i),
      date: DATES.find((d) => d === search["date"]),
      sort: SORTS.find((s) => s === search["sort"]),
      dir: search["dir"] === "asc" || search["dir"] === "desc" ? search["dir"] : undefined,
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size:
        (COMMISSION_PAGE_SIZES as readonly number[]).includes(size) && size !== DEFAULT_SIZE
          ? size
          : undefined,
    };
  },
  component: CommissionsRoute,
});

function toState(s: CommissionsSearch): CommissionsPageState {
  return {
    search: s.q ?? "",
    status: s.status ?? "all",
    affiliate: s.affiliate ?? "all",
    course: s.course ?? "all",
    student: s.student ?? "",
    order: s.order ?? "",
    date: s.date ?? "all",
    sort: s.sort ?? "date",
    dir: s.dir ?? "desc",
    page: s.page ?? 1,
    pageSize: s.size ?? DEFAULT_SIZE,
  };
}

function toSearch(state: CommissionsPageState): CommissionsSearch {
  return {
    q: state.search.trim() || undefined,
    status: state.status === "all" ? undefined : state.status,
    affiliate: state.affiliate === "all" ? undefined : state.affiliate,
    course: state.course === "all" ? undefined : state.course,
    student: state.student || undefined,
    order: state.order || undefined,
    date: state.date === "all" ? undefined : state.date,
    sort: state.sort === "date" ? undefined : state.sort,
    dir: state.dir === "desc" ? undefined : state.dir,
    page: state.page > 1 ? state.page : undefined,
    size: state.pageSize === DEFAULT_SIZE ? undefined : state.pageSize,
  };
}

function CommissionsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const handleChange = useCallback(
    (patch: Partial<CommissionsPageState>) => {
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
  // Reset keeps a sidebar status view (e.g. Pending) until it's the only filter left.
  const handleReset = useCallback(() => {
    navigate({
      search: (prev) => {
        const others =
          prev.q || prev.affiliate || prev.course || prev.student || prev.order || prev.date;
        return { size: prev.size, status: others ? prev.status : undefined };
      },
      replace: true,
    });
  }, [navigate]);
  return (
    <CommissionsListPage state={toState(search)} onChange={handleChange} onReset={handleReset} />
  );
}
