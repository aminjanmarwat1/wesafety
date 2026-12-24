import { useEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Banknote,
  Coins,
  CreditCard,
  Download,
  Loader2,
  RotateCcw,
  Search,
  Undo2,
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
import { errorMessage } from "@/api/client";
import {
  LEDGER_STATUSES,
  VIEW_TYPES,
  transactionsApi,
  type LedgerListQuery,
  type LedgerSortKey,
  type LedgerStat,
  type LedgerView,
} from "@/api/transactions";
import { useTransactionList } from "@/hooks/useTransactions";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { AdminPagination } from "../common/AdminPagination";
import { DateRangeFilter } from "../common/DateRangeFilter";
import { AdminKpiCard } from "../dashboard/AdminKpiCard";
import { TransactionDrawer } from "./TransactionDrawer";
import { TransactionsTable } from "./TransactionsTable";
import { LedgerPortalContext, type LedgerPortal } from "./ledgerPortal";
import { UserFilter } from "./UserFilter";
import { STATUS_META, TXN_PAGE_SIZES, TYPE_META, VIEW_META } from "./transactionMeta";

export type TransactionsPageState = LedgerListQuery;

/** A summary card's value: "—" when the source is outside the user's permissions. */
const statValue = (s: LedgerStat | null | undefined) =>
  s === null ? "—" : formatCurrency(s?.amount ?? 0, { compact: true });
const NO_ACCESS = "Not included in your access";

const SEARCH_DEBOUNCE_MS = 300;
const VIEWS: { id: LedgerView; label: string }[] = [
  { id: "all", label: "All" },
  { id: "course", label: "Course payments" },
  { id: "commission", label: "Commissions" },
  { id: "wallet", label: "Wallet" },
];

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
    <Select value={value} onValueChange={(v) => onChange(v as T)}>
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

export function TransactionsPage({
  portal = "admin",
  state,
  selectedId,
  onChange,
  onReset,
  onSelect,
}: {
  /** "sa" when the Super Admin portal shows the ledger (references link to its pages). */
  portal?: LedgerPortal;
  state: TransactionsPageState;
  selectedId: string | null;
  onChange: (patch: Partial<TransactionsPageState>) => void;
  onReset: () => void;
  onSelect: (id: string | null) => void;
}) {
  const list = useTransactionList(state);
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
  const summary = data?.summary;
  // Only the types this user may see (the server decides from their permissions).
  const viewTypes = VIEW_TYPES[state.view].filter((t) => !data || data.types.includes(t));
  const filtered =
    state.search !== "" ||
    state.type !== "all" ||
    state.status !== "all" ||
    state.role !== "all" ||
    state.userId !== "all" ||
    state.direction !== "all" ||
    state.date.preset !== "all";

  const ids = data?.items.map((r) => r.id) ?? [];
  const index = selectedId ? ids.indexOf(selectedId) : -1;

  function toggleSort(key: LedgerSortKey) {
    onChange(
      state.sort === key
        ? { sort: key, dir: state.dir === "asc" ? "desc" : "asc" }
        : { sort: key, dir: "desc" },
    );
  }

  // The server builds the file: every row the filters match, within this user's access.
  async function exportCsv() {
    setExporting(true);
    try {
      const file = await transactionsApi.export(state, "csv");
      toast.success(`Exported ${formatNumber(data?.total ?? 0)} transactions.`, {
        description: file,
      });
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't export transactions."));
    } finally {
      setExporting(false);
    }
  }

  return (
    <LedgerPortalContext.Provider value={portal}>
      <PageContainer>
        <PageHeader
          title={VIEW_META[state.view].title}
          description={VIEW_META[state.view].description}
          actions={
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
          }
        />

        {list.error ? (
          <div className="rounded-xl border border-border bg-card py-10 shadow-card">
            <ErrorState
              title="We couldn't load transactions"
              description="Check your connection and try again."
              onRetry={list.refetch}
            />
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <AdminKpiCard
                label="Course Payments"
                value={statValue(stats?.payments)}
                hint={
                  stats?.payments === null
                    ? NO_ACCESS
                    : `${formatNumber(stats?.payments.count ?? 0)} paid · ${formatCurrency(stats?.payments.last30 ?? 0, { compact: true })} in 30 days`
                }
                icon={<CreditCard className="size-4" />}
                loading={list.loading}
                error={list.error}
              />
              <AdminKpiCard
                label="Commissions"
                value={statValue(stats?.commissions)}
                hint={
                  stats?.commissions === null
                    ? NO_ACCESS
                    : `${formatNumber(stats?.commissions.count ?? 0)} earned · excl. reversed`
                }
                icon={<Coins className="size-4" />}
                loading={list.loading}
                error={list.error}
              />
              <AdminKpiCard
                label="Payouts"
                value={statValue(stats?.payouts)}
                hint={
                  stats?.payouts === null
                    ? NO_ACCESS
                    : `${formatNumber(stats?.payouts.count ?? 0)} paid · ${formatCurrency(stats?.payouts.last30 ?? 0, { compact: true })} in 30 days`
                }
                icon={<Banknote className="size-4" />}
                loading={list.loading}
                error={list.error}
              />
              <AdminKpiCard
                label="Refunds"
                value={statValue(stats?.refunds)}
                hint={
                  stats?.refunds === null
                    ? NO_ACCESS
                    : `${formatNumber(stats?.refunds.count ?? 0)} issued · ${formatCurrency(stats?.refunds.last30 ?? 0, { compact: true })} in 30 days`
                }
                icon={<Undo2 className="size-4" />}
                loading={list.loading}
                error={list.error}
              />
            </div>

            <div
              role="tablist"
              aria-label="Transaction views"
              className="relative flex gap-1 overflow-x-auto border-b border-border scrollbar-slim"
            >
              {VIEWS.map((v) => {
                const active = state.view === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onChange({ view: v.id, type: "all" })}
                    className={cn(
                      "-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "border-primary text-foreground"
                        : "border-transparent text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {v.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-card">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={searchDraft}
                    onChange={(e) => setSearchDraft(e.target.value)}
                    placeholder="Search transaction ID, user, reference or description…"
                    aria-label="Search transactions"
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
                <DateRangeFilter
                  value={state.date}
                  onChange={(date) => onChange({ date })}
                  className="lg:w-[190px]"
                />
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
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
                <FilterSelect
                  label="Type"
                  value={state.type}
                  onChange={(type) => onChange({ type })}
                  options={[
                    { id: "all" as const, label: "All types" },
                    ...viewTypes.map((t) => ({
                      id: t,
                      label: `${TYPE_META[t].label}${data ? ` (${data.typeCounts[t] ?? 0})` : ""}`,
                    })),
                  ]}
                />
                <FilterSelect
                  label="Status"
                  value={state.status}
                  onChange={(status) => onChange({ status })}
                  options={[
                    { id: "all" as const, label: "All statuses" },
                    ...LEDGER_STATUSES.map((s) => ({ id: s, label: STATUS_META[s].label })),
                  ]}
                />
                <FilterSelect
                  label="User type"
                  value={state.role}
                  onChange={(role) => onChange({ role, userId: "all" })}
                  options={[
                    { id: "all" as const, label: "All user types" },
                    { id: "student" as const, label: "Students" },
                    { id: "affiliate" as const, label: "Affiliates" },
                    { id: "sales_agent" as const, label: "Sales agents" },
                  ]}
                />
                <UserFilter
                  value={state.userId}
                  options={(data?.users ?? []).filter(
                    (u) => state.role === "all" || u.role === state.role,
                  )}
                  onChange={(userId) => onChange({ userId })}
                />
                <FilterSelect
                  label="Direction"
                  value={state.direction}
                  onChange={(direction) => onChange({ direction })}
                  options={[
                    { id: "all" as const, label: "Credits & debits" },
                    { id: "credit" as const, label: "Credits only" },
                    { id: "debit" as const, label: "Debits only" },
                  ]}
                />
              </div>
            </div>

            {summary ? (
              <div
                className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-border bg-surface/50 px-4 py-3 text-sm"
                aria-live="polite"
              >
                <span className="inline-flex items-center gap-2 font-medium">
                  <ArrowLeftRight className="size-4 text-muted-foreground" />
                  {formatNumber(summary.count)} transactions
                </span>
                <span>
                  <span className="text-muted-foreground">Credits </span>
                  <span className="tabular font-semibold text-success">
                    +{formatCurrency(summary.credits)}
                  </span>
                </span>
                <span>
                  <span className="text-muted-foreground">Debits </span>
                  <span className="tabular font-semibold">−{formatCurrency(summary.debits)}</span>
                </span>
                {summary.points ? (
                  <span>
                    <span className="text-muted-foreground">Points </span>
                    <span className="tabular font-semibold">
                      {summary.points > 0 ? "+" : "−"}
                      {formatNumber(Math.abs(summary.points))}
                    </span>
                  </span>
                ) : null}
                <span className="text-xs text-muted-foreground sm:ml-auto">
                  Completed only · direction is from the user's side
                </span>
              </div>
            ) : null}

            <div
              className={cn("transition-opacity", list.refreshing && "opacity-60")}
              aria-busy={list.refreshing}
            >
              {list.loading ? (
                <div className="rounded-xl border border-border bg-card shadow-card">
                  <LoadingState rows={10} />
                </div>
              ) : !data || data.items.length === 0 ? (
                <div className="rounded-xl border border-border bg-card shadow-card">
                  <EmptyState
                    icon={<ArrowLeftRight className="size-5" />}
                    title={filtered ? "No transactions match your filters" : "No transactions yet"}
                    description={
                      filtered
                        ? "Try a different search, date range or filter."
                        : "Payments, commissions, payouts and rewards appear here as they happen."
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
                <TransactionsTable
                  rows={data.items}
                  sort={state.sort}
                  dir={state.dir}
                  selectedId={selectedId}
                  onSort={toggleSort}
                  onOpen={(id) => onSelect(id)}
                />
              )}
            </div>

            {data && data.total > 0 ? (
              <AdminPagination
                label="Transactions pagination"
                page={data.page}
                pageCount={data.totalPages}
                pageSize={state.pageSize}
                pageSizes={TXN_PAGE_SIZES}
                total={data.total}
                onPageChange={(page) => onChange({ page })}
                onPageSizeChange={(pageSize) => onChange({ pageSize })}
              />
            ) : null}
          </div>
        )}

        <TransactionDrawer
          id={selectedId}
          onClose={() => onSelect(null)}
          position={index >= 0 ? { index, total: ids.length } : null}
          onStep={(d) => {
            const next = ids[index + d];
            if (next) onSelect(next);
          }}
        />
      </PageContainer>
    </LedgerPortalContext.Provider>
  );
}
