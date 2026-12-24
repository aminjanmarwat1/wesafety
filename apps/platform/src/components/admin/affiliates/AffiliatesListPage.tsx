import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Clock,
  Download,
  Handshake,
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
import { CardSkeleton, EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { affiliatesApi, type AffiliateList, type AffiliateListItem, type AffiliatePeriod, type AffiliateSort, type ApiAffiliateStatus } from "@/api/affiliates";
import { useAffiliatesList } from "@/hooks/useAffiliates";
import { useCan } from "@/hooks/useCan";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { MockScenario } from "@/services/adminDashboardApi";

import { AdminPagination } from "../common/AdminPagination";
import { AdminKpiCard } from "../dashboard/AdminKpiCard";
import { downloadCsv, formatDay } from "../students/studentMeta";
import { AffiliatesTable } from "./AffiliatesTable";
import { AFFILIATE_PAGE_SIZES, PERIODS, periodLabel } from "./affiliateMeta";
import { useAffiliateActions } from "./useAffiliateActions";

export interface AffiliatesPageState {
  search: string;
  status: ApiAffiliateStatus | "all";
  period: AffiliatePeriod;
  sort: AffiliateSort;
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
}

const SEARCH_DEBOUNCE_MS = 300;
const TITLES: Record<string, string> = {
  active: "Active affiliates",
  pending: "Pending approval",
  suspended: "Suspended affiliates",
  rejected: "Rejected applications",
  inactive: "Inactive affiliates",
};
const STATUS_OPTIONS = [
  { id: "all", label: "All statuses" },
  { id: "active", label: "Active" },
  { id: "pending", label: "Pending approval" },
  { id: "suspended", label: "Suspended" },
  { id: "rejected", label: "Rejected" },
  { id: "inactive", label: "Inactive" },
];

function TopPerformerCard({
  top,
  loading,
}: {
  top: AffiliateList["stats"]["top"] | undefined;
  loading: boolean;
}) {
  if (loading) return <CardSkeleton />;
  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-card transition-shadow duration-200 hover:shadow-elevated">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <p className="min-w-0 truncate text-sm font-medium text-muted-foreground">Top Performing</p>
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
          <Trophy className="size-4" />
        </span>
      </div>
      {top ? (
        <>
          <Link
            to="/admin/affiliates/$id"
            params={{ id: top.id }}
            className="mt-3 block truncate text-xl font-semibold tracking-tight text-foreground outline-none hover:text-primary hover:underline focus-visible:underline"
            title={top.name}
          >
            {top.name}
          </Link>
          <p className="mt-2 truncate text-xs text-muted-foreground">
            {formatCurrency(top.revenue, { compact: true })} · {formatNumber(top.conversions)}{" "}
            {top.conversions === 1 ? "paid order" : "paid orders"}
          </p>
        </>
      ) : (
        <>
          <p className="mt-3 text-xl font-semibold text-muted-foreground">—</p>
          <p className="mt-2 text-xs text-muted-foreground">No attributed sales yet</p>
        </>
      )}
    </div>
  );
}

export function AffiliatesListPage({
  state,
  scenario,
  onChange,
  onReset,
}: {
  state: AffiliatesPageState;
  scenario: MockScenario;
  onChange: (patch: Partial<AffiliatesPageState>) => void;
  onReset: () => void;
}) {
  const params = {
    search: state.search.trim() || undefined,
    status: state.status === "all" ? undefined : state.status,
    period: state.period,
    sort: state.sort,
    direction: state.dir,
  };
  const query = useAffiliatesList({ ...params, page: state.page, per_page: state.pageSize });
  // `?mock=error|empty` still previews those states without touching the data.
  const list = {
    ...query,
    error: query.error || scenario === "error",
    data: query.data && scenario === "empty" ? { ...query.data, items: [], pagination: { ...query.data.pagination, total: 0 } } : query.data,
  };
  const can = useCan();
  const actions = useAffiliateActions();
  const [exporting, setExporting] = useState(false);

  // Debounced search that never overwrites newer keystrokes.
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
  const filtered = state.search !== "" || state.status !== "all";

  function toggleSort(key: AffiliateSort) {
    onChange(
      state.sort === key
        ? { sort: key, dir: state.dir === "asc" ? "desc" : "asc" }
        : { sort: key, dir: key === "name" ? "asc" : "desc" },
    );
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const rows: AffiliateListItem[] = [];
      for (let page = 1; page <= 50; page++) {
        const chunk = await affiliatesApi.list({ ...params, page, per_page: 100 });
        rows.push(...chunk.items);
        if (page >= chunk.pagination.totalPages) break;
      }
      downloadCsv(
        `affiliates-${new Date().toISOString().slice(0, 10)}.csv`,
        [
          "Affiliate ID",
          "Name",
          "Email",
          "Referral code",
          "Status",
          "Commission rate",
          "Clicks",
          "Leads",
          "Sign-ups",
          "Conversions",
          "Orders",
          "Revenue (PKR)",
          "Commission (PKR)",
          "Joined",
        ],
        rows.map((r) => [
          r.id,
          r.name,
          r.email,
          r.code,
          r.status,
          r.commissionRate === null ? "Course rates" : `${r.commissionRate}%`,
          r.metrics.clicks,
          r.metrics.leads,
          r.metrics.signups,
          r.metrics.conversions,
          r.metrics.orders,
          r.metrics.revenue,
          r.metrics.commission,
          formatDay(r.joinedAt),
        ]),
      );
      toast.success(
        `Exported ${rows.length} affiliates (${periodLabel(state.period).toLowerCase()}).`,
      );
    } catch {
      toast.error("Couldn't export affiliates.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title={TITLES[state.status] ?? "Affiliates"}
        description="Partners who refer students — their traffic, sales and commission."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-9"
              onClick={() => void exportCsv()}
              disabled={exporting || !data?.pagination.total}
            >
              {exporting ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Download className="size-4" />
              )}
              Export
            </Button>
            {can("affiliates.create") ? (
              <Button asChild size="sm" className="h-9">
                <Link to="/admin/affiliates/add">
                  <Plus className="size-4" />
                  Add affiliate
                </Link>
              </Button>
            ) : null}
          </div>
        }
      />

      {list.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load affiliates"
            description="Check your connection and try again."
            onRetry={list.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <AdminKpiCard
              label="Total Affiliates"
              value={formatNumber(stats?.total ?? 0)}
              hint={`${formatNumber(stats?.suspended ?? 0)} suspended`}
              icon={<Handshake className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Active"
              value={formatNumber(stats?.active ?? 0)}
              hint={`${formatNumber(stats?.totals.clicks ?? 0)} clicks · ${formatNumber(stats?.totals.conversions ?? 0)} conversions`}
              icon={<UserCheck className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Pending Approval"
              value={formatNumber(stats?.pending ?? 0)}
              hint="Applications to review"
              icon={<Clock className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <TopPerformerCard top={stats?.top} loading={list.loading} />
          </div>

          {stats && stats.pending > 0 && state.status !== "pending" ? (
            <div className="flex flex-col gap-3 rounded-xl border border-warning/25 bg-warning-soft px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="flex items-center gap-2 text-sm text-warning-foreground">
                <Clock className="size-4 shrink-0" />
                {stats.pending} {stats.pending === 1 ? "application is" : "applications are"}{" "}
                waiting for review.
              </p>
              <Button
                size="sm"
                variant="outline"
                className="h-8 self-start bg-card sm:self-auto"
                onClick={() => onChange({ status: "pending" })}
              >
                Review applications
              </Button>
            </div>
          ) : null}

          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-card xl:flex-row xl:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Search name, email, ID or referral code…"
                aria-label="Search affiliates"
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
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:flex">
              <Select
                value={state.status}
                onValueChange={(status) =>
                  onChange({ status: status as AffiliatesPageState["status"] })
                }
              >
                <SelectTrigger className="h-9 text-xs xl:w-[170px]" aria-label="Status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={state.period}
                onValueChange={(period) =>
                  onChange({ period: period as AffiliatesPageState["period"] })
                }
              >
                <SelectTrigger className="h-9 text-xs xl:w-[160px]" aria-label="Period">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PERIODS.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {filtered || searchDraft || state.period !== "all" ? (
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
                  icon={<Handshake className="size-5" />}
                  title={filtered ? "No affiliates match your filters" : "No affiliates yet"}
                  description={
                    filtered
                      ? "Try a different search or status."
                      : "Add a partner to start tracking referrals."
                  }
                  action={
                    filtered ? (
                      <Button variant="outline" size="sm" onClick={onReset}>
                        Clear filters
                      </Button>
                    ) : can("affiliates.create") ? (
                      <Button asChild size="sm">
                        <Link to="/admin/affiliates/add">Add affiliate</Link>
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <>
                {state.period !== "all" ? (
                  <p className="mb-2 text-xs text-muted-foreground">
                    Clicks, leads, sign-ups, conversions and revenue for{" "}
                    <span className="font-medium text-foreground">
                      {periodLabel(state.period).toLowerCase()}
                    </span>
                    .
                  </p>
                ) : null}
                <AffiliatesTable
                  rows={data.items}
                  sort={state.sort}
                  dir={state.dir}
                  onSort={toggleSort}
                  onAction={actions.run}
                />
              </>
            )}
          </div>

          {data && data.pagination.total > 0 ? (
            <AdminPagination
              label="Affiliates pagination"
              page={data.pagination.page}
              pageCount={data.pagination.totalPages}
              pageSize={state.pageSize}
              pageSizes={AFFILIATE_PAGE_SIZES}
              total={data.pagination.total}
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
