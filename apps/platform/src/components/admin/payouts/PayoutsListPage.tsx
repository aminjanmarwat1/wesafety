import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  Ban,
  BadgeCheck,
  Banknote,
  CircleDollarSign,
  Download,
  Hourglass,
  Loader,
  Loader2,
  RotateCcw,
  Search,
  SearchCheck,
  Settings2,
  X,
  XCircle,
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
import {
  allPayouts,
  payoutApi,
  type PayoutListParams,
  type PayoutMethod,
  type PayoutSort,
  type PayoutStatus,
} from "@/api/payouts";
import { usePayoutOptions, usePayouts, usePayoutStats } from "@/hooks/usePayouts";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { AdminPagination } from "../common/AdminPagination";
import { AdminKpiCard } from "../dashboard/AdminKpiCard";
import { downloadCsv, formatDay } from "../students/studentMeta";
import { PayoutsTable } from "./PayoutsTable";
import {
  DATE_PRESETS,
  METHOD_OPTIONS,
  PAGE_TITLES,
  PAYOUT_PAGE_SIZES,
  PAYOUT_STATUS_META,
  STATUS_TABS,
  presetFrom,
  type PayoutDatePreset,
} from "./payoutMeta";
import { usePayoutActions } from "./usePayoutActions";

export interface PayoutsPageState {
  search: string;
  status: PayoutStatus | "all";
  method: PayoutMethod | "all";
  date: PayoutDatePreset;
  sort: PayoutSort;
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
}

const SEARCH_DEBOUNCE_MS = 300;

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
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.id} value={o.id}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function toParams(state: PayoutsPageState): PayoutListParams {
  return {
    search: state.search || undefined,
    status: state.status === "all" ? undefined : state.status,
    method: state.method === "all" ? undefined : state.method,
    date_from: presetFrom(state.date),
    sort: state.sort,
    direction: state.dir,
    page: state.page,
    per_page: state.pageSize,
  };
}

export function PayoutsListPage({
  state,
  onChange,
  onReset,
}: {
  state: PayoutsPageState;
  onChange: (patch: Partial<PayoutsPageState>) => void;
  onReset: () => void;
}) {
  const params = toParams(state);
  const list = usePayouts(params);
  const statsQ = usePayoutStats();
  const options = usePayoutOptions();
  const actions = usePayoutActions();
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
  const stats = statsQ.data;
  const can = options.data?.can;
  const filtered = state.search !== "" || state.method !== "all" || state.date !== "all";

  function toggleSort(key: PayoutSort) {
    onChange(
      state.sort === key
        ? { sort: key, dir: state.dir === "asc" ? "desc" : "asc" }
        : { sort: key, dir: "desc" },
    );
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const rows = await allPayouts((page) => payoutApi.list({ ...params, page, per_page: 100 }));
      downloadCsv(
        `payouts-${new Date().toISOString().slice(0, 10)}.csv`,
        [
          "Payout ID",
          "Affiliate",
          "Affiliate ID",
          "Partner code",
          "Amount",
          "Currency",
          "Method",
          "Account",
          "Status",
          "Requested",
          "Paid",
          "Reference",
          "Reason",
        ],
        rows.map((r) => [
          r.id,
          r.affiliate.name,
          r.affiliate.id,
          r.affiliate.code,
          r.amount,
          r.currency,
          r.methodLabel,
          r.account ?? "",
          PAYOUT_STATUS_META[r.status].label,
          formatDay(r.requestedAt ?? ""),
          r.paidAt ? formatDay(r.paidAt) : "",
          r.reference ?? "",
          r.reason ?? "",
        ]),
      );
      toast.success(`Exported ${rows.length} payouts.`);
    } catch {
      toast.error("Couldn't export payouts.");
    } finally {
      setExporting(false);
    }
  }

  const kpi = (
    label: string,
    status: PayoutStatus | null,
    icon: ReactNode,
    value?: string,
    hint?: string,
  ) => {
    const s = status ? stats?.byStatus[status] : null;
    return (
      <AdminKpiCard
        label={label}
        value={value ?? formatNumber(s?.count ?? 0)}
        hint={hint ?? `${formatCurrency(s?.amount ?? 0, { compact: true })}`}
        icon={icon}
        loading={statsQ.loading}
        error={statsQ.error}
      />
    );
  };

  return (
    <PageContainer>
      <PageHeader
        title={(state.status !== "all" && PAGE_TITLES[state.status]) || "Payouts"}
        description="Review, approve and send affiliate payouts. Requested amounts stay reserved in the wallet until they're paid or returned."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm" className="h-9">
              <Link to="/admin/payouts/settings">
                <Settings2 className="size-4" />
                Payout settings
              </Link>
            </Button>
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

      {list.error && !data ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title={list.forbidden ? "You don't have access to payouts" : "We couldn't load payouts"}
            description={
              list.forbidden
                ? "Ask a Super Admin for the Payouts permission."
                : "Check your connection and try again."
            }
            onRetry={list.forbidden ? undefined : list.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5">
          <section
            aria-label="Payout summary"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5"
          >
            {kpi(
              "Total Requested",
              null,
              <CircleDollarSign className="size-4" />,
              formatCurrency(stats?.totalRequested.amount ?? 0, { compact: true }),
              `${formatNumber(stats?.totalRequested.count ?? 0)} payouts`,
            )}
            {kpi("Pending", "pending", <Hourglass className="size-4" />)}
            {kpi("Under Review", "under_review", <SearchCheck className="size-4" />)}
            {kpi("Approved", "approved", <BadgeCheck className="size-4" />)}
            {kpi("Processing", "processing", <Loader className="size-4" />)}
            {kpi("Paid", "paid", <Banknote className="size-4" />)}
            {kpi("Failed", "failed", <XCircle className="size-4" />)}
            {kpi("Cancelled", "cancelled", <Ban className="size-4" />)}
            {kpi(
              "Total Paid Amount",
              null,
              <Banknote className="size-4" />,
              formatCurrency(stats?.totalPaid ?? 0, { compact: true }),
              `${formatCurrency(stats?.paidThisMonth.amount ?? 0, { compact: true })} this month`,
            )}
          </section>

          <div
            role="tablist"
            aria-label="Payout status"
            className="relative flex gap-1 overflow-x-auto border-b border-border scrollbar-slim"
          >
            {(["all", ...STATUS_TABS] as const).map((s) => {
              const active = state.status === s;
              const count = data?.counts[s];
              return (
                <button
                  key={s}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onChange({ status: s })}
                  className={cn(
                    "-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {s === "all" ? "All" : PAYOUT_STATUS_META[s].label}
                  {count !== undefined ? (
                    <span
                      className={cn(
                        "tabular rounded-full px-1.5 text-[11px]",
                        active ? "bg-primary-soft text-primary" : "bg-muted text-muted-foreground",
                      )}
                    >
                      {count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-card lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Search payout ID, affiliate, partner code or reference…"
                aria-label="Search payouts"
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
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:w-[340px]">
              <FilterSelect
                label="Method"
                value={state.method}
                onChange={(method) => onChange({ method })}
                options={METHOD_OPTIONS}
              />
              <FilterSelect
                label="Requested"
                value={state.date}
                onChange={(date) => onChange({ date })}
                options={DATE_PRESETS}
              />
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
                  icon={<Banknote className="size-5" />}
                  title={
                    filtered
                      ? "No payouts match your filters"
                      : state.status !== "all"
                        ? `No ${PAYOUT_STATUS_META[state.status].label.toLowerCase()} payouts`
                        : "No payouts yet"
                  }
                  description={
                    filtered
                      ? "Try a different search or filter."
                      : "Payouts appear here when an affiliate asks to be paid from their available balance."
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
              <PayoutsTable
                rows={data.items}
                sort={state.sort}
                dir={state.dir}
                can={can}
                onSort={toggleSort}
                onAction={actions.run}
              />
            )}
          </div>

          {data && data.pagination.total > 0 ? (
            <>
              <p className="text-xs text-muted-foreground" aria-live="polite">
                Total in these results:{" "}
                <span className="tabular font-medium text-foreground">
                  {formatCurrency(data.filteredAmount)}
                </span>
              </p>
              <AdminPagination
                label="Payouts pagination"
                page={data.pagination.page}
                pageCount={data.pagination.totalPages}
                pageSize={state.pageSize}
                pageSizes={PAYOUT_PAGE_SIZES}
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
