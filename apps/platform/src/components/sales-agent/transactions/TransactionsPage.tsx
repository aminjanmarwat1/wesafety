import { useEffect, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Search,
  SearchX,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { errorMessage } from "@/api/client";
import type { LedgerQuery } from "@/api/sales";
import { transactionsApi, type TransactionExportFormat } from "@/api/transactions";
import { usePartnerLedger } from "@/hooks/useTransactions";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { AdminPagination } from "../../admin/common/AdminPagination";
import { DateRangeFilter } from "../../admin/common/DateRangeFilter";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { PageViewTabs } from "../PageViewTabs";
import { TransactionDrawer } from "./TransactionDrawer";
import {
  LEDGER_STATUS,
  LEDGER_STATUSES,
  LEDGER_TYPE,
  LEDGER_TYPES,
  signedPkr,
  timestamp,
} from "./ledgerMeta";

const th =
  "whitespace-nowrap px-4 py-3 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground first:pl-5 last:pr-5";
const td = "px-4 py-3 align-middle first:pl-5 last:pr-5";

const EMPTY: Pick<LedgerQuery, "q" | "type" | "status" | "date"> = {
  q: "",
  type: "all",
  status: "all",
  date: { preset: "all" },
};

function FilterSelect({
  label,
  value,
  all,
  options,
  onChange,
}: {
  label: string;
  value: string;
  all: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        className={cn(
          "h-9 text-xs sm:w-40",
          value !== "all" && "border-primary/40 bg-primary-soft/40",
        )}
        aria-label={label}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{all}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function TransactionsPage({
  state,
  selectedId,
  onChange,
  onSelect,
}: {
  state: LedgerQuery;
  selectedId: string | null;
  onChange: (patch: Partial<LedgerQuery>) => void;
  onSelect: (id: string | null) => void;
}) {
  const q = usePartnerLedger(state);
  const d = q.data;
  const k = d && {
    balance: d.balance,
    moneyIn: d.summary.moneyIn,
    moneyOut: d.summary.moneyOut,
    notCredited: d.summary.pending,
  };
  const [exporting, setExporting] = useState(false);

  const [text, setText] = useState(state.q);
  const [synced, setSynced] = useState(state.q);
  if (state.q !== synced) {
    setSynced(state.q);
    setText(state.q);
  }
  useEffect(() => {
    if (text === state.q) return;
    const t = setTimeout(() => onChange({ q: text }), 300);
    return () => clearTimeout(t);
  }, [text, state.q, onChange]);

  const filtered =
    state.q !== "" || state.type !== "all" || state.status !== "all" || state.date.preset !== "all";
  const reset = () => {
    setText("");
    onChange(EMPTY);
  };
  const pageCount = Math.max(1, Math.ceil((d?.total ?? 0) / state.pageSize));

  // The server builds the file from every transaction matching the filters (not just this page).
  async function runExport(format: TransactionExportFormat) {
    if (!d?.total) return;
    setExporting(true);
    try {
      const file = await transactionsApi.partnerExport(state, format);
      toast.success(`Transactions exported as ${format === "csv" ? "CSV" : "Excel"}.`, {
        description: `${formatNumber(d.total)} transaction${d.total === 1 ? "" : "s"}${filtered ? " matching your filters" : ""} · ${file}`,
      });
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't export your transactions. Try again."));
    } finally {
      setExporting(false);
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title="Transactions"
        description="Every credit and debit to your wallet, in one ledger."
        actions={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="h-9" disabled={!d || d.total === 0 || exporting}>
                <Download className="size-4" />
                Export
                <ChevronDown className="size-3.5 opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                {filtered
                  ? `${formatNumber(d?.total ?? 0)} filtered transactions`
                  : `All ${formatNumber(d?.total ?? 0)} transactions`}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void runExport("csv")}>
                <FileText className="size-4" />
                CSV
                <span className="ml-auto font-mono text-[11px] text-muted-foreground">.csv</span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void runExport("xlsx")}>
                <FileSpreadsheet className="size-4" />
                Excel
                <span className="ml-auto font-mono text-[11px] text-muted-foreground">.xlsx</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load your transactions"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <div className="space-y-6" aria-busy={q.fetching}>
          <section
            aria-label="Ledger summary"
            className="grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 xl:grid-cols-4"
          >
            <AdminKpiCard
              label="Balance"
              value={formatCurrency(k?.balance ?? 0)}
              hint="Available in your wallet now"
              icon={<Wallet />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Money In"
              value={formatCurrency(k?.moneyIn ?? 0)}
              hint={filtered ? "Credited · matching your filters" : "Commission, rewards"}
              icon={<ArrowDownLeft />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Money Out"
              value={formatCurrency(k?.moneyOut ?? 0)}
              hint={filtered ? "Debited · matching your filters" : "Payouts and charges"}
              icon={<ArrowUpRight />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Not Yet Credited"
              value={formatCurrency(k?.notCredited ?? 0)}
              hint="Commission in its 7-day pending period"
              icon={<Clock />}
              loading={q.loading}
              error={q.error}
            />
          </section>

          <PageViewTabs
            label="Transaction type"
            value={state.type}
            onChange={(type) => onChange({ type })}
            tabs={[
              { value: "all", label: "All" },
              ...LEDGER_TYPES.map((t) => ({ value: t, label: LEDGER_TYPE[t].label })),
            ]}
          />
          <section
            aria-labelledby="ledger-title"
            className="rounded-xl border border-border bg-card"
          >
            <div className="space-y-3 border-b border-border px-5 py-4">
              <div>
                <h2 id="ledger-title" className="text-sm font-semibold">
                  Ledger
                </h2>
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {d
                    ? `${formatNumber(d.total)} transaction${d.total === 1 ? "" : "s"}${filtered ? ` ${d.total === 1 ? "matches" : "match"} your filters` : ""} · newest first · click one for details`
                    : "Loading transactions…"}
                </p>
              </div>
              <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
                <div className="relative w-full lg:max-w-72">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    aria-label="Search transactions"
                    placeholder="Transaction ID, reference or description"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    className="h-9 pl-9"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                  <FilterSelect
                    label="Status"
                    value={state.status}
                    all="All statuses"
                    options={LEDGER_STATUSES.map((s) => ({
                      value: s,
                      label: LEDGER_STATUS[s].label,
                    }))}
                    onChange={(v) => onChange({ status: v as LedgerQuery["status"] })}
                  />
                  <DateRangeFilter
                    value={state.date}
                    onChange={(date) => onChange({ date })}
                    className="col-span-2 sm:col-span-1 sm:w-44"
                  />
                  {filtered ? (
                    <Button variant="ghost" size="sm" className="h-9" onClick={reset}>
                      <X className="size-4" />
                      Reset
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>

            {q.loading ? (
              <div className="space-y-3 p-5" aria-busy="true">
                {Array.from({ length: 8 }, (_, i) => (
                  <Skeleton key={i} className="h-11 w-full" />
                ))}
              </div>
            ) : !d || d.items.length === 0 ? (
              <div className="py-8">
                <EmptyState
                  icon={<SearchX className="size-5 text-muted-foreground" />}
                  title={filtered ? "No transactions match" : "No transactions yet"}
                  description={
                    filtered
                      ? "Try a different search, type, status or date range."
                      : "Commission, payouts and adjustments will appear here."
                  }
                  action={
                    filtered ? (
                      <Button variant="outline" size="sm" onClick={reset}>
                        Clear filters
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <>
                {/* "relative" keeps sr-only labels inside the scroll box on narrow screens. */}
                <div className="relative overflow-x-auto">
                  <table className="w-full min-w-[1080px] text-sm">
                    <thead>
                      <tr className="border-b border-border">
                        <th className={th}>Transaction ID</th>
                        <th className={th}>Type</th>
                        <th className={th}>Reference</th>
                        <th className={th}>Description</th>
                        <th className={cn(th, "text-right")}>Amount</th>
                        <th className={cn(th, "text-right")}>Balance</th>
                        <th className={th}>Status</th>
                        <th className={th}>Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {d.items.map((t) => {
                        const type = LEDGER_TYPE[t.type];
                        const Icon = type.icon;
                        const st = LEDGER_STATUS[t.status];
                        const credit = t.amount > 0;
                        const affects = t.balance !== null;
                        return (
                          <tr
                            key={t.id}
                            className={cn(
                              "cursor-pointer transition-colors hover:bg-surface",
                              selectedId === t.id && "bg-primary-soft/40",
                            )}
                            onClick={(e) => {
                              const target = e.target as HTMLElement;
                              if (!e.currentTarget.contains(target) || target.closest("button, a"))
                                return;
                              onSelect(t.id);
                            }}
                          >
                            <td className={td}>
                              <button
                                type="button"
                                onClick={() => onSelect(t.id)}
                                aria-label={`Open transaction ${t.id}`}
                                className="whitespace-nowrap rounded-sm font-mono text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/30"
                              >
                                {t.id}
                              </button>
                            </td>
                            <td className={td}>
                              <span className="inline-flex items-center gap-2 whitespace-nowrap font-medium">
                                <span
                                  className={cn(
                                    "grid size-7 place-items-center rounded-lg",
                                    credit
                                      ? "bg-primary-soft text-primary"
                                      : "bg-muted text-muted-foreground",
                                  )}
                                >
                                  <Icon className="size-3.5" />
                                </span>
                                {type.label}
                              </span>
                            </td>
                            <td
                              className={cn(
                                td,
                                "whitespace-nowrap font-mono text-xs text-muted-foreground",
                              )}
                            >
                              {t.reference ?? "—"}
                            </td>
                            <td className={cn(td, "max-w-[340px]")}>
                              <span className="block truncate">{t.description}</span>
                              {t.detail ? (
                                <span className="block truncate text-xs text-muted-foreground">
                                  {t.detail}
                                </span>
                              ) : null}
                            </td>
                            <td
                              className={cn(
                                td,
                                "tabular whitespace-nowrap text-right font-semibold",
                                !affects
                                  ? "text-muted-foreground"
                                  : credit
                                    ? "text-success"
                                    : "text-foreground",
                                t.status === "rejected" && "line-through",
                              )}
                            >
                              {signedPkr(t.amount)}
                            </td>
                            <td className={cn(td, "tabular whitespace-nowrap text-right")}>
                              {affects ? (
                                formatCurrency(t.balance ?? 0)
                              ) : (
                                <span className="text-xs text-muted-foreground">
                                  {t.status === "pending" ? "Not yet credited" : "No change"}
                                </span>
                              )}
                            </td>
                            <td className={td}>
                              <ToneBadge tone={st.tone} label={st.label} />
                            </td>
                            <td
                              className={cn(td, "whitespace-nowrap text-xs text-muted-foreground")}
                            >
                              {timestamp(t.date)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="border-t border-border px-5 py-3">
                  <AdminPagination
                    label="Transactions pagination"
                    page={Math.min(state.page, pageCount)}
                    pageCount={pageCount}
                    pageSize={state.pageSize}
                    pageSizes={[20, 50, 100]}
                    total={d.total}
                    onPageChange={(page) => onChange({ page })}
                    onPageSizeChange={(pageSize) => onChange({ pageSize, page: 1 })}
                  />
                </div>
              </>
            )}
          </section>
        </div>
      )}

      <TransactionDrawer id={selectedId} onClose={() => onSelect(null)} />
    </PageContainer>
  );
}
