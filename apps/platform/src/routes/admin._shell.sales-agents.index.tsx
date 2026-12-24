import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  SalesAgentsListPage,
  type SalesAgentsPageState,
} from "@/components/admin/sales-agents/SalesAgentsListPage";
import { AGENT_PAGE_SIZES } from "@/components/admin/sales-agents/agentMeta";
import { previewScenario, type RawSearch } from "@/lib/adminSearch";
import {
  AGENT_PERIODS,
  type AgentPeriod,
  type AgentSortKey,
  type SalesAgentStatus,
} from "@/api/salesAgents";

interface SalesAgentsSearch {
  q?: string | undefined;
  status?: SalesAgentStatus | undefined;
  region?: string | undefined;
  period?: Exclude<AgentPeriod, "90d"> | undefined;
  sort?: AgentSortKey | undefined;
  dir?: "asc" | "desc" | undefined;
  page?: number | undefined;
  size?: number | undefined;
  mock?: "empty" | "error" | undefined;
}

const STATUSES: SalesAgentStatus[] = ["active", "on_leave", "inactive"];
const SORTS: AgentSortKey[] = [
  "name",
  "leads",
  "sales",
  "revenue",
  "commission",
  "target",
  "attainment",
];
const DEFAULT_SORT: AgentSortKey = "attainment";
const DEFAULT_SIZE = AGENT_PAGE_SIZES[0];
const defaultDir = (sort: AgentSortKey) => (sort === "name" ? "asc" : "desc");

export const Route = createFileRoute("/admin/_shell/sales-agents/")({
  head: () => ({
    meta: [
      { title: "Sales agents — TST Partner Admin" },
      {
        name: "description",
        content: "Pipeline, sales, commission and target progress per agent.",
      },
    ],
  }),
  validateSearch: (search: RawSearch): SalesAgentsSearch => {
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    const q = search["q"];
    const region = search["region"];
    return {
      q: typeof q === "string" && q.trim() ? q : undefined,
      status: STATUSES.find((s) => s === search["status"]),
      region: typeof region === "string" && region ? region : undefined,
      period: AGENT_PERIODS.map((p) => p.id).find(
        (p): p is Exclude<AgentPeriod, "90d"> => p !== "90d" && p === search["period"],
      ),
      sort: SORTS.find((s) => s === search["sort"] && s !== DEFAULT_SORT),
      dir: search["dir"] === "asc" || search["dir"] === "desc" ? search["dir"] : undefined,
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size:
        (AGENT_PAGE_SIZES as readonly number[]).includes(size) && size !== DEFAULT_SIZE
          ? size
          : undefined,
      mock: previewScenario(search["mock"]),
    };
  },
  component: SalesAgentsRoute,
});

function toState(search: SalesAgentsSearch): SalesAgentsPageState {
  const sort = search.sort ?? DEFAULT_SORT;
  return {
    search: search.q ?? "",
    status: search.status ?? "all",
    region: search.region ?? "all",
    period: search.period ?? "90d",
    sort,
    dir: search.dir ?? defaultDir(sort),
    page: search.page ?? 1,
    pageSize: search.size ?? DEFAULT_SIZE,
  };
}

function toSearch(state: SalesAgentsPageState, mock: SalesAgentsSearch["mock"]): SalesAgentsSearch {
  return {
    mock,
    q: state.search.trim() || undefined,
    status: state.status === "all" ? undefined : state.status,
    region: state.region === "all" ? undefined : state.region,
    period: state.period === "90d" ? undefined : state.period,
    sort: state.sort === DEFAULT_SORT ? undefined : state.sort,
    dir: state.dir === defaultDir(state.sort) ? undefined : state.dir,
    page: state.page > 1 ? state.page : undefined,
    size: state.pageSize === DEFAULT_SIZE ? undefined : state.pageSize,
  };
}

function SalesAgentsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const handleChange = useCallback(
    (patch: Partial<SalesAgentsPageState>) => {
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
    <SalesAgentsListPage state={toState(search)} onChange={handleChange} onReset={handleReset} />
  );
}
