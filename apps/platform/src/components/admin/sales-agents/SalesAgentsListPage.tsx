import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Briefcase,
  CircleDollarSign,
  Download,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Trophy,
  UserCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useSalesAgentsList } from "@/hooks/useAdminSalesAgents";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  AGENT_PERIODS,
  salesAgentsApi,
  type AgentListQuery,
  type AgentSortKey,
} from "@/api/salesAgents";
import { AdminPagination } from "../common/AdminPagination";
import { AdminKpiCard } from "../dashboard/AdminKpiCard";
import { downloadCsv } from "../students/studentMeta";
import { SalesAgentsTable } from "./SalesAgentsTable";
import { AGENT_PAGE_SIZES, AGENT_STATUS_META, PERIOD_HINT } from "./agentMeta";
import { useAgentActions } from "./useAgentActions";

export type SalesAgentsPageState = AgentListQuery;

const SEARCH_DEBOUNCE_MS = 300;

export function SalesAgentsListPage({
  state,
  onChange,
  onReset,
}: {
  state: SalesAgentsPageState;
  onChange: (patch: Partial<SalesAgentsPageState>) => void;
  onReset: () => void;
}) {
  const list = useSalesAgentsList(state);
  const actions = useAgentActions();
  const [exporting, setExporting] = useState(false);

  const [searchDraft, setSearchDraft] = useState(state.search);
  const pushedSearch = useRef(state.search);
  useEffect(() => {
    if (state.search !== pushedSearch.current) {
      pushedSearch.current = state.search;
      setSearchDraft(state.search);
    }
  }, [state.search]);
  useEffect(() => {
    if (searchDraft === pushedSearch.current) return;
    const timer = setTimeout(() => {
      pushedSearch.current = searchDraft;
      onChange({ search: searchDraft });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchDraft, onChange]);

  const data = list.data;
  const stats = data?.stats;
  const filtered = state.search !== "" || state.status !== "all" || state.region !== "all";
  const periodHint = PERIOD_HINT[state.period];
  const top = stats?.topPerformers ?? [];

  function toggleSort(key: AgentSortKey) {
    onChange(
      state.sort === key
        ? { sort: key, dir: state.dir === "asc" ? "desc" : "asc" }
        : { sort: key, dir: key === "name" ? "asc" : "desc" },
    );
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const rows = await salesAgentsApi.exportRows(state);
      downloadCsv(
        `sales-agents-${new Date().toISOString().slice(0, 10)}.csv`,
        [
          "Agent ID",
          "Name",
          "Email",
          "Region",
          "Status",
          "Commission rate",
          "Leads",
          "Sales",
          "Revenue (PKR)",
          "Commission (PKR)",
          "Target (PKR)",
          "Attainment %",
        ],
        rows.map((r) => [
          r.id,
          r.name,
          r.email,
          r.region,
          AGENT_STATUS_META[r.status].label,
          `${r.commissionRate}%`,
          r.leads,
          r.sales,
          r.revenue,
          r.commission,
          r.target,
          Math.round(r.attainment),
        ]),
      );
      toast.success(`Exported ${rows.length} sales agents (${periodHint}).`);
    } catch {
      toast.error("Couldn't export sales agents.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title="Sales agents"
        description="Your sales team — pipeline, closed sales, commission and progress against target."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-9"
              onClick={() => void exportCsv()}
              disabled={exporting || !data?.total}
            >
              {exporting ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Download className="size-4" />
              )}
              Export
            </Button>
            <Button asChild size="sm" className="h-9">
              <Link to="/admin/sales-agents/add">
                <Plus className="size-4" />
                Add sales agent
              </Link>
            </Button>
          </div>
        }
      />

      {list.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load sales agents"
            description="Check your connection and try again."
            onRetry={list.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <AdminKpiCard
              label="Total Agents"
              value={formatNumber(stats?.total ?? 0)}
              hint={`${formatNumber(stats?.onLeave ?? 0)} on leave`}
              icon={<Briefcase className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Active"
              value={formatNumber(stats?.active ?? 0)}
              hint="Taking new leads"
              icon={<UserCheck className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Top Performers"
              value={formatNumber(top.length)}
              hint={
                top.length
                  ? `${top
                      .slice(0, 2)
                      .map((t) => `${t.name.split(" ")[0]} ${Math.round(t.attainment)}%`)
                      .join(" · ")} — on target`
                  : `No one on target ${periodHint}`
              }
              icon={<Trophy className="size-4" />}
              loading={list.loading}
            />
            <AdminKpiCard
              label="Total Sales"
              value={formatCurrency(stats?.revenue ?? 0, { compact: true })}
              hint={`${formatNumber(stats?.sales ?? 0)} sales ${periodHint}`}
              icon={<CircleDollarSign className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-card xl:flex-row xl:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Search name, email, ID or region…"
                aria-label="Search sales agents"
                className="h-9 bg-surface pl-9 pr-9"
              />
              {searchDraft ? (
                <button
                  type="button"
                  onClick={() => setSearchDraft("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <X className="size-4" />
                </button>
              ) : null}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 xl:flex">
              <Select
                value={state.status}
                onValueChange={(status) =>
                  onChange({ status: status as SalesAgentsPageState["status"] })
                }
              >
                <SelectTrigger className="h-9 text-xs xl:w-[140px]" aria-label="Status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="on_leave">On leave</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
              <Select value={state.region} onValueChange={(region) => onChange({ region })}>
                <SelectTrigger className="h-9 text-xs xl:w-[140px]" aria-label="Region">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All regions</SelectItem>
                  {(data?.regions ?? []).map((r) => (
                    <SelectItem key={r} value={r}>
                      {r}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={state.period}
                onValueChange={(period) =>
                  onChange({ period: period as SalesAgentsPageState["period"] })
                }
              >
                <SelectTrigger className="h-9 text-xs xl:w-[150px]" aria-label="Period">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {AGENT_PERIODS.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {filtered || searchDraft || state.period !== "90d" ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-9 text-muted-foreground"
                onClick={onReset}
              >
                <RotateCcw className="size-3.5" />
                Reset
              </Button>
            ) : null}
          </div>

          <div
            className={cn("transition-opacity", list.refreshing && "opacity-60")}
            aria-busy={list.refreshing}
          >
            {list.loading ? (
              <div className="rounded-xl border border-border bg-card shadow-card">
                <LoadingState rows={8} />
              </div>
            ) : !data || data.items.length === 0 ? (
              <div className="rounded-xl border border-border bg-card shadow-card">
                <EmptyState
                  icon={<Briefcase className="size-5" />}
                  title={filtered ? "No sales agents match your filters" : "No sales agents yet"}
                  description={
                    filtered ? "Try a different search or filter." : "Add your first sales agent."
                  }
                  action={
                    filtered ? (
                      <Button variant="outline" size="sm" onClick={onReset}>
                        Clear filters
                      </Button>
                    ) : (
                      <Button asChild size="sm">
                        <Link to="/admin/sales-agents/add">Add sales agent</Link>
                      </Button>
                    )
                  }
                />
              </div>
            ) : (
              <>
                <p className="mb-2 text-xs text-muted-foreground">
                  Leads, sales, revenue, commission and target{" "}
                  <span className="font-medium text-foreground">{periodHint}</span>.
                </p>
                <SalesAgentsTable
                  rows={data.items}
                  sort={state.sort}
                  dir={state.dir}
                  onSort={toggleSort}
                  onAction={actions.run}
                />
              </>
            )}
          </div>

          {data && data.total > 0 ? (
            <AdminPagination
              label="Sales agents pagination"
              page={data.page}
              pageCount={data.pageCount}
              pageSize={state.pageSize}
              pageSizes={AGENT_PAGE_SIZES}
              total={data.total}
              onPageChange={(page) => onChange({ page })}
              onPageSizeChange={(pageSize) => onChange({ pageSize })}
            />
          ) : null}
        </div>
      )}

      {actions.dialogs}
    </PageContainer>
  );
}
