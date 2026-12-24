import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  BadgeCheck,
  Clock,
  Download,
  Loader2,
  RotateCcw,
  Scale,
  Search,
  Wallet,
  X,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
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
import { DataCard } from "@/components/common/StatCard";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import {
  commissionsApi,
  type ApiCommission,
  type ApiCommissionStatus,
  type CommissionListParams,
  type CommissionSort,
  type CommissionStats,
} from "@/api/commissions";
import { presetFrom, useCommissionOptions, useCommissionsList } from "@/hooks/useCommissions";
import { useCan } from "@/hooks/useCan";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { AdminPagination } from "../common/AdminPagination";
import { AdminKpiCard } from "../dashboard/AdminKpiCard";
import { downloadCsv, formatDay } from "../students/studentMeta";
import { CommissionsTable } from "./CommissionsTable";
import {
  COMMISSION_PAGE_SIZES,
  COMMISSION_VIEWS,
  DATE_PRESETS,
  STATUS_META,
  TITLES,
  type DatePreset,
} from "./commissionMeta";
import { useCommissionActions } from "./useCommissionActions";

export interface CommissionsPageState {
  search: string;
  status: ApiCommissionStatus | "all";
  /** AFF-0001 */
  affiliate: string | "all";
  /** Course code. */
  course: string | "all";
  /** Learner number (from links, e.g. a student profile). */
  student: string;
  /** Order number (from links, e.g. an order page). */
  order: string;
  date: DatePreset;
  sort: CommissionSort;
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
}

const SEARCH_DEBOUNCE_MS = 300;
const axisStyle = { fontSize: 12, fill: "var(--color-muted-foreground)" };
const compact = (v: number) =>
  new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v);

export function toParams(state: CommissionsPageState): CommissionListParams {
  return {
    search: state.search.trim() || undefined,
    status: state.status === "all" ? undefined : state.status,
    affiliate: state.affiliate === "all" ? undefined : state.affiliate,
    course: state.course === "all" ? undefined : state.course,
    student: state.student || undefined,
    order: state.order || undefined,
    date_from: presetFrom(state.date),
    sort: state.sort,
    direction: state.dir,
    page: state.page,
    per_page: state.pageSize,
  };
}

export function MonthlyChart({ data }: { data: CommissionStats["months"] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} margin={{ left: 0, right: 4, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisStyle} minTickGap={12} />
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          width={44}
          tickFormatter={compact}
        />
        <Tooltip
          contentStyle={{
            borderRadius: 10,
            border: "1px solid var(--color-border)",
            background: "var(--color-card)",
            color: "var(--color-card-foreground)",
            fontSize: 12,
          }}
          formatter={(v: number) => formatCurrency(v)}
        />
        <Bar
          dataKey="amount"
          name="Commission earned"
          fill="var(--color-chart-5)"
          radius={[4, 4, 0, 0]}
          maxBarSize={28}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

function FilterSelect<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: string }[];
}) {
  return (
    <Select value={value} onValueChange={(v) => v && onChange(v as T)}>
      <SelectTrigger className="h-9 text-xs" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-72">
        {options.map((o) => (
          <SelectItem key={o.id} value={o.id}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Exports every page of the current filter (server-side), 100 rows per request. */
export async function exportCommissions(
  params: CommissionListParams,
  fetchPage: (
    p: CommissionListParams,
  ) => ReturnType<typeof commissionsApi.list> = commissionsApi.list,
) {
  const rows: ApiCommission[] = [];
  for (let page = 1; page <= 100; page++) {
    const chunk = await fetchPage({ ...params, page, per_page: 100 });
    rows.push(...chunk.items);
    if (page >= chunk.pagination.totalPages) break;
  }
  downloadCsv(
    `commissions-${new Date().toISOString().slice(0, 10)}.csv`,
    [
      "Commission ID",
      "Affiliate",
      "Affiliate code",
      "Order",
      "Learner",
      "Course",
      "Basis (PKR)",
      "Rate",
      "Rule",
      "Commission (PKR)",
      "Reversed (PKR)",
      "Payable (PKR)",
      "Status",
      "Earned",
      "Available",
    ],
    rows.map((r) => [
      r.id,
      r.affiliate.name,
      r.affiliate.code,
      r.order.id,
      r.customer?.name ?? "",
      r.course?.title ?? "",
      r.basis,
      r.rateSummary,
      r.ruleName ?? r.ruleSourceLabel,
      r.amount,
      r.reversedAmount,
      r.payable,
      STATUS_META[r.status].label,
      formatDay(r.earnedAt),
      r.availableAt ? formatDay(r.availableAt) : formatDay(r.validationEndsAt),
    ]),
  );
  return rows.length;
}

export function CommissionsListPage({
  state,
  onChange,
  onReset,
}: {
  state: CommissionsPageState;
  onChange: (patch: Partial<CommissionsPageState>) => void;
  onReset: () => void;
}) {
  const can = useCan();
  const list = useCommissionsList(toParams(state));
  const options = useCommissionOptions();
  const actions = useCommissionActions();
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
  const validationDays = data?.validationDays ?? options.data?.validationDays ?? 14;
  const filtered =
    state.search !== "" ||
    state.status !== "all" ||
    state.affiliate !== "all" ||
    state.course !== "all" ||
    state.student !== "" ||
    state.order !== "" ||
    state.date !== "all";

  function toggleSort(key: CommissionSort) {
    onChange(
      state.sort === key
        ? { sort: key, dir: state.dir === "asc" ? "desc" : "asc" }
        : { sort: key, dir: key === "affiliate" ? "asc" : "desc" },
    );
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const n = await exportCommissions(toParams(state));
      toast.success(`Exported ${n} commissions.`);
    } catch {
      toast.error("Couldn't export commissions.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title={(state.status !== "all" && TITLES[state.status]) || "Commissions"}
        description={`What affiliates earn on each paid, attributed order item — validated for ${validationDays} days, then available for payout.`}
        actions={
          <div className="flex flex-wrap gap-2">
            {can("commission_rules.view") ? (
              <Button asChild variant="outline" size="sm" className="h-9">
                <Link to="/admin/commissions/rules">
                  <Scale className="size-4" />
                  Commission rules
                </Link>
              </Button>
            ) : null}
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
          </div>
        }
      />

      {list.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load commissions"
            description="Check your connection and try again."
            onRetry={list.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <AdminKpiCard
              label="Total Commission"
              value={formatCurrency(stats?.total.amount ?? 0, { compact: true })}
              hint={`${formatNumber(stats?.total.count ?? 0)} payable · this month ${formatCurrency(stats?.thisMonth ?? 0, { compact: true })}`}
              icon={<Wallet className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Pending"
              value={formatCurrency(stats?.pending.amount ?? 0, { compact: true })}
              hint={`${formatNumber(stats?.pending.count ?? 0)} in validation`}
              icon={<Clock className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Available"
              value={formatCurrency(stats?.available.amount ?? 0, { compact: true })}
              hint={`${formatNumber(stats?.available.count ?? 0)} ready for payout`}
              icon={<Scale className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Paid"
              value={formatCurrency(stats?.paid.amount ?? 0, { compact: true })}
              hint={`${formatNumber(stats?.paid.count ?? 0)} paid out`}
              icon={<BadgeCheck className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
          </div>

          {state.status === "all" && data && data.stats.all > 0 ? (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
              <DataCard
                title="Commission by month"
                description={`Payable commission earned · this month ${formatCurrency(data.stats.thisMonth)} · last month ${formatCurrency(data.stats.previousMonth)}`}
                className="min-w-0 xl:col-span-2"
              >
                <MonthlyChart data={data.stats.months} />
              </DataCard>
              <DataCard title="By status">
                <ul className="space-y-3">
                  {COMMISSION_VIEWS.map((s) => {
                    const b = data.stats[s];
                    return (
                      <li key={s}>
                        <button
                          type="button"
                          onClick={() => onChange({ status: s })}
                          className="flex w-full items-center justify-between gap-3 rounded-md px-1 py-0.5 text-left text-sm outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span>
                            <span className="block font-medium">{STATUS_META[s].label}</span>
                            <span className="block text-xs text-muted-foreground">
                              {STATUS_META[s].hint}
                            </span>
                          </span>
                          <span className="text-right">
                            <span className="tabular block font-semibold">
                              {formatCurrency(b.amount, { compact: true })}
                            </span>
                            <span className="tabular block text-xs text-muted-foreground">
                              {formatNumber(b.count)}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </DataCard>
            </div>
          ) : null}

          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-card">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchDraft}
                  onChange={(e) => setSearchDraft(e.target.value)}
                  placeholder="Search commission ID, order, affiliate, learner, course or rule…"
                  aria-label="Search commissions"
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
              {filtered || searchDraft ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-9 self-start text-muted-foreground lg:self-auto"
                  onClick={onReset}
                >
                  <RotateCcw className="size-3.5" />
                  Reset
                </Button>
              ) : null}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <FilterSelect
                label="Status"
                value={state.status}
                onChange={(status) => onChange({ status })}
                options={[
                  { id: "all" as const, label: "All statuses" },
                  ...COMMISSION_VIEWS.map((s) => ({ id: s, label: STATUS_META[s].label })),
                ]}
              />
              <FilterSelect
                label="Affiliate"
                value={state.affiliate}
                onChange={(affiliate) => onChange({ affiliate })}
                options={[
                  { id: "all", label: "All affiliates" },
                  ...(options.data?.affiliates ?? []).map((a) => ({
                    id: a.id,
                    label: `${a.name} · ${a.code}`,
                  })),
                ]}
              />
              <FilterSelect
                label="Course"
                value={state.course}
                onChange={(course) => onChange({ course })}
                options={[
                  { id: "all", label: "All courses" },
                  ...(options.data?.courses ?? []).map((c) => ({ id: c.code, label: c.title })),
                ]}
              />
              <FilterSelect
                label="Date"
                value={state.date}
                onChange={(date) => onChange({ date })}
                options={DATE_PRESETS}
              />
            </div>
            {state.student || state.order ? (
              <div className="flex flex-wrap gap-2 text-xs">
                {state.student ? (
                  <button
                    type="button"
                    onClick={() => onChange({ student: "" })}
                    className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2.5 py-1 font-medium text-primary"
                  >
                    Learner {state.student}{" "}
                    <X className="size-3" aria-label="Remove learner filter" />
                  </button>
                ) : null}
                {state.order ? (
                  <button
                    type="button"
                    onClick={() => onChange({ order: "" })}
                    className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2.5 py-1 font-medium text-primary"
                  >
                    Order {state.order} <X className="size-3" aria-label="Remove order filter" />
                  </button>
                ) : null}
              </div>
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
                  icon={<Wallet className="size-5" />}
                  title={filtered ? "No commissions match your filters" : "No commissions yet"}
                  description={
                    filtered
                      ? "Try a different search or filter."
                      : "Commissions are created automatically when a referred learner's order is paid."
                  }
                  action={
                    filtered ? (
                      <Button variant="outline" size="sm" onClick={onReset}>
                        Clear filters
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <CommissionsTable
                rows={data.items}
                sort={state.sort}
                dir={state.dir}
                onSort={toggleSort}
                onAction={actions.run}
              />
            )}
          </div>

          {data && data.pagination.total > 0 ? (
            <>
              {filtered ? (
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  Payable in these results:{" "}
                  <span className="font-medium text-foreground">
                    {formatCurrency(data.filteredPayable)}
                  </span>
                </p>
              ) : null}
              <AdminPagination
                label="Commissions pagination"
                page={data.pagination.page}
                pageCount={data.pagination.totalPages}
                pageSize={state.pageSize}
                pageSizes={COMMISSION_PAGE_SIZES}
                total={data.pagination.total}
                onPageChange={(page) => onChange({ page })}
                onPageSizeChange={(pageSize) => onChange({ pageSize })}
              />
            </>
          ) : null}
        </div>
      )}
      {actions.dialogs}
    </PageContainer>
  );
}
