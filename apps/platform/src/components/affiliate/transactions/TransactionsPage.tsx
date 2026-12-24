import { useEffect, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Search,
  SearchX,
  Sheet as SheetIcon,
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
import {
  PARTNER_TXN_STATUSES,
  PARTNER_TXN_TYPES,
  transactionsApi,
  type AffiliateLedgerQuery,
  type TransactionExportFormat,
} from "@/api/transactions";
import { usePartnerLedger } from "@/hooks/useTransactions";
import { useMyWallet } from "@/hooks/useWallet";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

type TransactionsQuery = AffiliateLedgerQuery;
type ExportFormat = TransactionExportFormat;
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { AdminPagination } from "../../admin/common/AdminPagination";
import { DateRangeFilter } from "../../admin/common/DateRangeFilter";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { TXN_ICON } from "../dashboard/txnIcons";
import { TXN_STATUS, TXN_TYPE, whenLabel } from "../dashboard/affiliateMeta";
import { TransactionDrawer } from "./TransactionDrawer";
import { RefLink } from "./transactionBits";
import { signedAmount } from "./transactionMeta";

const th =
  "whitespace-nowrap px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground";
const thNum = cn(th, "text-right");
const td = "px-3 py-3 align-middle";
const tdNum = cn(td, "tabular text-right");

const EXPORTS: { format: ExportFormat; label: string; icon: typeof FileText }[] = [
  { format: "csv", label: "CSV", icon: FileText },
  { format: "xlsx", label: "Excel", icon: FileSpreadsheet },
  { format: "pdf", label: "PDF", icon: SheetIcon },
];

const EMPTY_FILTERS: Pick<TransactionsQuery, "q" | "type" | "status" | "date"> = {
  q: "",
  type: "all",
  status: "all",
  date: { preset: "all" },
};

export function TransactionsPage({
  state,
  selectedId,
  onChange,
  onSelect,
}: {
  state: TransactionsQuery;
  selectedId: string | null;
  onChange: (patch: Partial<TransactionsQuery>) => void;
  onSelect: (id: string | null) => void;
}) {
  const q = usePartnerLedger(state);
  const d = q.data;
  const wallet = useMyWallet();
  const [exporting, setExporting] = useState<ExportFormat | null>(null);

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

  const pageCount = Math.max(1, Math.ceil((d?.total ?? 0) / state.pageSize));
  const filtered =
    state.q !== "" || state.type !== "all" || state.status !== "all" || state.date.preset !== "all";
  const reset = () => {
    setText("");
    onChange(EMPTY_FILTERS);
  };

  // The server builds the file from the whole filtered statement (every page).
  async function runExport(format: ExportFormat) {
    setExporting(format);
    try {
      const fileName = await transactionsApi.partnerExport(state, format);
      const label = EXPORTS.find((e) => e.format === format)!.label;
      const rows = d?.total ?? 0;
      toast.success(`Transactions exported as ${label}.`, {
        description: `${formatNumber(rows)} transaction${rows === 1 ? "" : "s"}${filtered ? " matching your filters" : ""} · ${fileName}`,
      });
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't export your transactions. Try again."));
    } finally {
      setExporting(null);
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title="Transactions"
        description="Your complete financial history — every credit and debit to your wallet."
        actions={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className="h-9"
                disabled={!d || d.total === 0 || !!exporting}
              >
                {exporting ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Download className="size-4" />
                )}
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
              {EXPORTS.map((e) => (
                <DropdownMenuItem key={e.format} onSelect={() => void runExport(e.format)}>
                  <e.icon className="size-4" />
                  {e.label}
                  <span className="ml-auto font-mono text-[11px] text-muted-foreground">
                    .{e.format}
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load your transactions"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5" aria-busy={q.fetching}>
          <section
            aria-label="Transaction summary"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
          >
            <AdminKpiCard
              label="Money In"
              value={formatCurrency(d?.summary.moneyIn ?? 0)}
              hint={filtered ? "Credited · matching your filters" : "Credited to your wallet"}
              icon={<ArrowDownLeft className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Money Out"
              value={formatCurrency(d?.summary.moneyOut ?? 0)}
              hint={filtered ? "Debited · matching your filters" : "Payouts and deductions"}
              icon={<ArrowUpRight className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Not Yet Credited"
              value={formatCurrency(d?.summary.pending ?? 0)}
              hint="Commissions still in validation"
              icon={<Clock className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Wallet Balance"
              value={formatCurrency(wallet.data?.wallet.available ?? 0)}
              hint="Available now"
              icon={<Wallet className="size-4" />}
              loading={wallet.loading}
              error={wallet.error}
            />
          </section>

          <section
            aria-labelledby="transactions-title"
            className="rounded-xl border border-border bg-card shadow-card"
          >
            <div className="space-y-3 border-b border-border px-5 py-4">
              <div>
                <h2 id="transactions-title" className="text-sm font-semibold">
                  Transaction history
                </h2>
                <p className="text-xs text-muted-foreground">
                  Newest first. Click a transaction to see how it changed your balance.
                </p>
              </div>
              <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
                <div className="relative w-full lg:max-w-xs">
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
                  <Select
                    value={state.type}
                    onValueChange={(v) => onChange({ type: v as TransactionsQuery["type"] })}
                  >
                    <SelectTrigger className="h-9 text-xs sm:w-40" aria-label="Transaction type">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All types</SelectItem>
                      {PARTNER_TXN_TYPES.map((t) => (
                        <SelectItem key={t} value={t}>
                          {TXN_TYPE[t]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={state.status}
                    onValueChange={(v) => onChange({ status: v as TransactionsQuery["status"] })}
                  >
                    <SelectTrigger className="h-9 text-xs sm:w-40" aria-label="Status">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All statuses</SelectItem>
                      {PARTNER_TXN_STATUSES.map((s) => (
                        <SelectItem key={s} value={s}>
                          {TXN_STATUS[s].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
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
                      : "Commissions, payouts and other wallet activity will appear here."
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
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1080px] text-sm">
                    <thead className="bg-surface/60">
                      <tr>
                        <th className={th}>Transaction ID</th>
                        <th className={th}>Type</th>
                        <th className={th}>Reference</th>
                        <th className={th}>Description</th>
                        <th className={thNum}>Amount</th>
                        <th className={thNum}>Balance</th>
                        <th className={th}>Status</th>
                        <th className={thNum}>Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {d.items.map((t) => {
                        const Icon = TXN_ICON[t.type];
                        const s = TXN_STATUS[t.status];
                        const credit = t.amount > 0;
                        return (
                          <tr
                            key={t.id}
                            className={cn(
                              "cursor-pointer transition-colors hover:bg-surface/50",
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
                                className="whitespace-nowrap rounded-sm font-mono text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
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
                                      ? "bg-success-soft text-success"
                                      : "bg-muted text-muted-foreground",
                                  )}
                                >
                                  <Icon className="size-3.5" />
                                </span>
                                {TXN_TYPE[t.type]}
                              </span>
                            </td>
                            <td className={cn(td, "whitespace-nowrap")}>
                              <RefLink value={t.ref} />
                            </td>
                            <td className={cn(td, "max-w-[340px]")}>
                              <span className="line-clamp-2 text-muted-foreground">
                                {t.description}
                              </span>
                            </td>
                            <td
                              className={cn(
                                tdNum,
                                "whitespace-nowrap font-semibold",
                                credit ? "text-success" : "text-foreground",
                                t.balance === null && t.status === "pending" && "opacity-60",
                                t.status === "rejected" && "text-muted-foreground line-through",
                              )}
                            >
                              {signedAmount(t.amount)}
                            </td>
                            <td className={cn(tdNum, "whitespace-nowrap")}>
                              {t.balance === null ? (
                                <span className="text-xs text-muted-foreground">
                                  Not yet credited
                                </span>
                              ) : (
                                formatCurrency(t.balance)
                              )}
                            </td>
                            <td className={td}>
                              <ToneBadge tone={s.tone} label={s.label} />
                            </td>
                            <td
                              className={cn(
                                tdNum,
                                "whitespace-nowrap text-xs text-muted-foreground",
                              )}
                            >
                              {whenLabel(t.date)}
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
