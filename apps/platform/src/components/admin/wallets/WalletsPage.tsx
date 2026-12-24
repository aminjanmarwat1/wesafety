import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Clock,
  Download,
  Loader2,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
  TrendingUp,
  Undo2,
  Wallet as WalletIcon,
  WalletCards,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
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
  allWalletTransactions,
  walletApi,
  type WalletListParams,
  type WalletTotals,
  type WalletTxnParams,
} from "@/api/wallet";
import { presetFrom } from "@/hooks/useCommissions";
import { useWalletStats, useWalletTransactions, useWallets } from "@/hooks/useWallet";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { AdminPagination } from "../common/AdminPagination";
import { AdminKpiCard } from "../dashboard/AdminKpiCard";
import { downloadCsv, formatDay } from "../students/studentMeta";
import { TransactionsTable, TxnIcon, WalletLink, WalletStatusBadge } from "./WalletBits";
import {
  BALANCE_FILTERS,
  DATE_PRESETS,
  TXN_FILTERS,
  TXN_TYPE_LABEL,
  WALLET_PAGE_SIZES,
  WALLET_STATUS_META,
  money,
  signed,
  txnFilterParams,
  type TxnListState,
  type WalletListState,
} from "./walletMeta";

export type WalletsView = "overview" | "balances" | "transactions";

const axisStyle = { fontSize: 12, fill: "var(--color-muted-foreground)" };
const compact = (v: number) =>
  new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v);

function Kpis({ totals, loading }: { totals: WalletTotals | undefined; loading: boolean }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
      <AdminKpiCard
        label="Available"
        value={formatCurrency(totals?.available ?? 0, { compact: true })}
        hint={`${formatNumber(totals?.withAvailable ?? 0)} wallets with a balance`}
        icon={<WalletCards className="size-4" />}
        loading={loading}
      />
      <AdminKpiCard
        label="Pending"
        value={formatCurrency(totals?.pending ?? 0, { compact: true })}
        hint="Commissions in their validation period"
        icon={<Clock className="size-4" />}
        loading={loading}
      />
      <AdminKpiCard
        label="Lifetime Earned"
        value={formatCurrency(totals?.earned ?? 0, { compact: true })}
        hint="Commissions credited to wallets"
        icon={<TrendingUp className="size-4" />}
        loading={loading}
      />
      <AdminKpiCard
        label="Lifetime Reversed"
        value={formatCurrency(totals?.reversed ?? 0, { compact: true })}
        hint="Refunds and voided commissions"
        icon={<Undo2 className="size-4" />}
        loading={loading}
      />
      <AdminKpiCard
        label="Active Wallets"
        value={`${formatNumber(totals?.active ?? 0)} / ${formatNumber(totals?.wallets ?? 0)}`}
        hint={`${formatNumber(totals?.onHold ?? 0)} on hold`}
        icon={<ShieldCheck className="size-4" />}
        loading={loading}
      />
    </div>
  );
}

function useDebounced(value: string, push: (v: string) => void) {
  const [draft, setDraft] = useState(value);
  const pushed = useRef(value);
  useEffect(() => {
    if (value !== pushed.current) {
      pushed.current = value;
      setDraft(value);
    }
  }, [value]);
  useEffect(() => {
    if (draft === pushed.current) return;
    const t = setTimeout(() => {
      pushed.current = draft;
      push(draft);
    }, 300);
    return () => clearTimeout(t);
  }, [draft, push]);
  return [draft, setDraft] as const;
}

function SearchBox({
  value,
  onChange,
  label,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  placeholder: string;
}) {
  return (
    <div className="relative min-w-0 flex-1">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className="h-9 bg-surface pl-9 pr-9"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
        >
          <X className="size-4" />
        </button>
      ) : null}
    </div>
  );
}

function FilterSelect<T extends string>({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: string }[];
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={(v) => v && onChange(v as T)}>
      <SelectTrigger className={cn("h-9 text-xs", className)} aria-label={label}>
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

// --- Overview --------------------------------------------------------------------------

function OverviewView() {
  const q = useWalletStats();
  if (q.error)
    return (
      <div className="rounded-xl border border-border bg-card py-10 shadow-card">
        <ErrorState
          title="We couldn't load wallets"
          description="Check your connection and try again."
          onRetry={q.refetch}
        />
      </div>
    );
  const d = q.data;
  if (!q.loading && d && d.totals.wallets === 0)
    return (
      <div className="space-y-5">
        <Kpis totals={d.totals} loading={false} />
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <EmptyState
            icon={<WalletIcon className="size-5" />}
            title="No wallets yet"
            description="Every affiliate gets a wallet when their account is created."
          />
        </div>
      </div>
    );
  return (
    <div className="space-y-5">
      <Kpis totals={d?.totals} loading={q.loading} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <DataCard
          title="Cash flow"
          description="Credits and debits posted to wallets · last 12 months"
          className="min-w-0 xl:col-span-2"
        >
          {d ? (
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={d.cashflow} margin={{ left: 0, right: 4, top: 8, bottom: 0 }}>
                <CartesianGrid
                  vertical={false}
                  stroke="var(--color-border)"
                  strokeDasharray="3 3"
                />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  tick={axisStyle}
                  minTickGap={12}
                />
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
                  formatter={(v: number) => money(v)}
                />
                <Legend
                  wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
                  iconType="circle"
                  iconSize={8}
                />
                <Bar
                  dataKey="credits"
                  name="Credits (commissions, adjustments)"
                  fill="var(--color-chart-3)"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={22}
                />
                <Bar
                  dataKey="debits"
                  name="Debits (reversals, adjustments)"
                  fill="var(--color-chart-1)"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={22}
                />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <LoadingState rows={4} />
          )}
        </DataCard>
        <div className="min-w-0 space-y-4">
          <section className="rounded-xl border border-border bg-card p-5 shadow-card">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Scale className="size-4 text-primary" />
              Ledger
            </div>
            {d ? (
              <>
                <p className="tabular mt-3 text-2xl font-semibold tracking-tight">
                  {formatNumber(d.ledger.transactions)}
                </p>
                <p className="text-xs text-muted-foreground">
                  transactions · {money(d.ledger.credits)} in · {money(d.ledger.debits)} out ·{" "}
                  {formatNumber(d.ledger.adjustments)} manual{" "}
                  {d.ledger.adjustments === 1 ? "adjustment" : "adjustments"}
                </p>
                <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground">
                  {d.totals.owed > 0
                    ? `${money(d.totals.owed)} is owed by ${d.totals.withOwed} ${d.totals.withOwed === 1 ? "wallet" : "wallets"} after reversals — recovered from their next commissions. `
                    : "No wallet owes a reversal. "}
                  {money(d.totals.reserved)} is reserved in open payouts and {money(d.totals.paid)}{" "}
                  has been paid out.
                </p>
              </>
            ) : (
              <LoadingState rows={2} />
            )}
          </section>
          <DataCard title="By status">
            {d ? (
              <dl className="space-y-3">
                {(
                  [
                    ["active", d.totals.active],
                    ["on_hold", d.totals.onHold],
                    ["closed", d.totals.closed],
                  ] as const
                ).map(([status, count]) => (
                  <div key={status} className="flex items-center justify-between text-sm">
                    <dt className="flex items-center gap-2">
                      <WalletStatusBadge status={status} />
                    </dt>
                    <dd className="tabular font-semibold">
                      {formatNumber(count)} {count === 1 ? "wallet" : "wallets"}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <LoadingState rows={2} />
            )}
          </DataCard>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <DataCard
          title="Largest balances"
          padded={false}
          actions={
            <Button asChild size="sm" variant="ghost">
              <Link to="/admin/wallets" search={{ view: "balances" }}>
                All balances
              </Link>
            </Button>
          }
        >
          {!d ? (
            <LoadingState rows={5} />
          ) : d.topBalances.length === 0 ? (
            <EmptyState
              title="No balances yet"
              description="Commissions appear here once they're available."
            />
          ) : (
            <ul className="divide-y divide-border">
              {d.topBalances.map((w) => (
                <li key={w.id} className="flex items-center gap-3 px-5 py-3">
                  <span className="min-w-0 flex-1">
                    <WalletLink
                      id={w.id}
                      name={w.affiliate.name}
                      className="block text-sm font-medium"
                    />
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="font-mono">{w.affiliate.code}</span>
                      {w.status !== "active" ? <WalletStatusBadge status={w.status} /> : null}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="tabular block text-sm font-semibold">
                      {money(w.available)}
                    </span>
                    <span className="tabular block text-xs text-muted-foreground">
                      + {money(w.pending)} pending
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </DataCard>
        <DataCard
          title="Recent transactions"
          padded={false}
          actions={
            <Button asChild size="sm" variant="ghost">
              <Link to="/admin/wallets" search={{ view: "transactions" }}>
                All transactions
              </Link>
            </Button>
          }
        >
          {!d ? (
            <LoadingState rows={5} />
          ) : d.recent.length === 0 ? (
            <EmptyState title="No transactions yet" />
          ) : (
            <ul className="divide-y divide-border">
              {d.recent.map((t) => (
                <li key={t.id} className="flex items-center gap-3 px-5 py-3">
                  <TxnIcon type={t.type} direction={t.direction} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{t.description}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {t.wallet ? (
                        <WalletLink id={t.wallet.id} name={t.wallet.affiliate.name} />
                      ) : null}{" "}
                      · {formatDay(t.createdAt ?? "")}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "tabular whitespace-nowrap text-sm font-semibold",
                      t.direction === "credit" ? "text-success" : "text-foreground",
                    )}
                  >
                    {signed(t.direction, t.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </DataCard>
      </div>
    </div>
  );
}

// --- Balances --------------------------------------------------------------------------

function SortTh({
  label,
  k,
  state,
  onChange,
  align = "right",
  className,
}: {
  label: string;
  k: WalletListState["sort"];
  state: WalletListState;
  onChange: (p: Partial<WalletListState>) => void;
  align?: "left" | "right";
  className?: string;
}) {
  const active = state.sort === k;
  const Icon = !active ? ArrowUpDown : state.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      aria-sort={active ? (state.dir === "asc" ? "ascending" : "descending") : undefined}
      className={cn(
        "whitespace-nowrap px-3 py-3 font-semibold",
        align === "right" ? "text-right" : "text-left",
        className,
      )}
    >
      <button
        type="button"
        onClick={() =>
          onChange(
            active
              ? { sort: k, dir: state.dir === "asc" ? "desc" : "asc" }
              : { sort: k, dir: k === "name" ? "asc" : "desc" },
          )
        }
        className={cn(
          "inline-flex items-center gap-1 rounded-sm uppercase outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring",
          align === "right" && "flex-row-reverse",
          active && "text-foreground",
        )}
      >
        {label}
        <Icon className={cn("size-3.5", !active && "opacity-50")} />
      </button>
    </th>
  );
}

const listParams = (s: WalletListState): WalletListParams => ({
  search: s.search || undefined,
  status: s.status === "all" ? undefined : s.status,
  balance: s.balance === "all" ? undefined : s.balance,
  sort: s.sort,
  direction: s.dir,
  page: s.page,
  per_page: s.pageSize,
});

function BalancesView({
  state,
  onChange,
  onReset,
}: {
  state: WalletListState;
  onChange: (p: Partial<WalletListState>) => void;
  onReset: () => void;
}) {
  const list = useWallets(listParams(state));
  const [search, setSearch] = useDebounced(state.search, (v) => onChange({ search: v }));
  const [exporting, setExporting] = useState(false);
  const data = list.data;
  const filtered = state.search !== "" || state.status !== "all" || state.balance !== "all";

  async function exportCsv() {
    setExporting(true);
    try {
      const rows = [];
      for (let page = 1; ; page++) {
        const r = await walletApi.list({ ...listParams(state), page, per_page: 100 });
        rows.push(...r.items);
        if (page >= r.pagination.totalPages || page >= 50) break;
      }
      downloadCsv(
        `wallet-balances-${new Date().toISOString().slice(0, 10)}.csv`,
        [
          "Wallet",
          "Affiliate",
          "Partner code",
          "Status",
          "Available (PKR)",
          "Pending (PKR)",
          "Lifetime earned (PKR)",
          "Lifetime reversed (PKR)",
          "Lifetime paid (PKR)",
          "Owed (PKR)",
          "Last transaction",
          "Updated",
        ],
        rows.map((w) => [
          w.id,
          w.affiliate.name,
          w.affiliate.code,
          WALLET_STATUS_META[w.status].label,
          w.available,
          w.pending,
          w.lifetimeEarned,
          w.lifetimeReversed,
          w.lifetimePaid,
          w.amountOwed,
          w.lastTransaction ? formatDay(w.lastTransaction.at ?? "") : "",
          formatDay(w.updatedAt ?? ""),
        ]),
      );
      toast.success(`Exported ${rows.length} wallet balances.`);
    } catch {
      toast.error("Couldn't export balances.");
    } finally {
      setExporting(false);
    }
  }

  if (list.error)
    return (
      <div className="rounded-xl border border-border bg-card py-10 shadow-card">
        <ErrorState
          title="We couldn't load wallets"
          description="Check your connection and try again."
          onRetry={list.refetch}
        />
      </div>
    );
  return (
    <div className="space-y-5">
      <Kpis totals={data?.totals} loading={list.loading} />
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-card lg:flex-row lg:items-center">
        <SearchBox
          value={search}
          onChange={setSearch}
          label="Search wallets"
          placeholder="Search affiliate, email, partner code or wallet ID…"
        />
        <div className="grid grid-cols-2 gap-2 lg:flex">
          <FilterSelect
            label="Wallet status"
            value={state.status}
            onChange={(status) => onChange({ status })}
            className="lg:w-[140px]"
            options={[
              { id: "all" as const, label: "All statuses" },
              { id: "active" as const, label: "Active" },
              { id: "on_hold" as const, label: "On hold" },
              { id: "closed" as const, label: "Closed" },
            ]}
          />
          <FilterSelect
            label="Balance"
            value={state.balance}
            onChange={(balance) => onChange({ balance })}
            className="lg:w-[160px]"
            options={BALANCE_FILTERS}
          />
        </div>
        <div className="flex gap-2">
          {filtered || search ? (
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
      </div>

      <div
        className={cn(
          "overflow-hidden rounded-xl border border-border bg-card shadow-card transition-opacity",
          list.refreshing && "opacity-60",
        )}
      >
        {list.loading ? (
          <LoadingState rows={8} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            icon={<WalletIcon className="size-5" />}
            title={filtered ? "No wallets match your filters" : "No wallets yet"}
            description={
              filtered
                ? "Try a different search or filter."
                : "Every affiliate gets a wallet when their account is created."
            }
            action={
              filtered ? (
                <Button variant="outline" size="sm" onClick={onReset}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="relative overflow-x-auto scrollbar-slim">
            <table className="w-full min-w-[1040px] text-sm">
              <thead>
                <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
                  <SortTh
                    label="Affiliate"
                    k="name"
                    state={state}
                    onChange={onChange}
                    align="left"
                    className="pl-5"
                  />
                  <th scope="col" className="px-3 py-3 text-left font-semibold">
                    Status
                  </th>
                  <SortTh label="Available" k="available" state={state} onChange={onChange} />
                  <SortTh label="Pending" k="pending" state={state} onChange={onChange} />
                  <SortTh label="Lifetime earned" k="earned" state={state} onChange={onChange} />
                  <SortTh
                    label="Lifetime reversed"
                    k="reversed"
                    state={state}
                    onChange={onChange}
                  />
                  <SortTh
                    label="Last transaction"
                    k="last"
                    state={state}
                    onChange={onChange}
                    align="left"
                  />
                  <SortTh
                    label="Updated"
                    k="updated"
                    state={state}
                    onChange={onChange}
                    align="left"
                    className="pr-5"
                  />
                </tr>
              </thead>
              <tbody>
                {data.items.map((w) => (
                  <tr
                    key={w.id}
                    className="border-b border-border/70 last:border-0 hover:bg-surface/70"
                  >
                    <td className="py-3 pl-5 pr-3">
                      <div className="max-w-[220px]">
                        <WalletLink
                          id={w.id}
                          name={w.affiliate.name}
                          className="block font-medium"
                        />
                        <p className="truncate font-mono text-[11px] text-muted-foreground">
                          {w.id} · {w.affiliate.code}
                        </p>
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <WalletStatusBadge status={w.status} />
                    </td>
                    <td className="tabular whitespace-nowrap px-3 py-3 text-right font-semibold">
                      {money(w.available)}
                      {w.amountOwed > 0 ? (
                        <span className="block text-[11px] font-normal text-warning-foreground">
                          owes {money(w.amountOwed)}
                        </span>
                      ) : null}
                    </td>
                    <td className="tabular whitespace-nowrap px-3 py-3 text-right text-muted-foreground">
                      {money(w.pending)}
                    </td>
                    <td className="tabular whitespace-nowrap px-3 py-3 text-right">
                      {money(w.lifetimeEarned)}
                    </td>
                    <td className="tabular whitespace-nowrap px-3 py-3 text-right text-muted-foreground">
                      {money(w.lifetimeReversed)}
                    </td>
                    <td className="px-3 py-3">
                      {w.lastTransaction ? (
                        <div className="max-w-[210px]">
                          <p
                            className={cn(
                              "tabular whitespace-nowrap text-xs font-medium",
                              w.lastTransaction.direction === "credit"
                                ? "text-success"
                                : "text-foreground",
                            )}
                          >
                            {signed(w.lastTransaction.direction, w.lastTransaction.amount)}
                          </p>
                          <p
                            className="truncate text-[11px] text-muted-foreground"
                            title={w.lastTransaction.description}
                          >
                            {formatDay(w.lastTransaction.at ?? "")} ·{" "}
                            {TXN_TYPE_LABEL[w.lastTransaction.type]}
                          </p>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">No activity yet</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap py-3 pl-3 pr-5 text-xs text-muted-foreground">
                      {formatDay(w.updatedAt ?? "")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {data && data.pagination.total > 0 ? (
        <AdminPagination
          label="Wallets pagination"
          page={data.pagination.page}
          pageCount={data.pagination.totalPages}
          pageSize={state.pageSize}
          pageSizes={WALLET_PAGE_SIZES}
          total={data.pagination.total}
          onPageChange={(page) => onChange({ page })}
          onPageSizeChange={(pageSize) => onChange({ pageSize })}
        />
      ) : null}
    </div>
  );
}

// --- Transactions ----------------------------------------------------------------------

const txnParams = (s: TxnListState): WalletTxnParams => ({
  search: s.search || undefined,
  ...txnFilterParams(s.type),
  date_from: presetFrom(s.date),
  sort: s.sort,
  direction: s.dir,
  page: s.page,
  per_page: s.pageSize,
});

function TransactionsView({
  state,
  onChange,
  onReset,
}: {
  state: TxnListState;
  onChange: (p: Partial<TxnListState>) => void;
  onReset: () => void;
}) {
  const list = useWalletTransactions(null, txnParams(state));
  const [search, setSearch] = useDebounced(state.search, (v) => onChange({ search: v }));
  const [exporting, setExporting] = useState(false);
  const data = list.data;
  const filtered = state.search !== "" || state.type !== "all" || state.date !== "all";

  async function exportCsv() {
    setExporting(true);
    try {
      const rows = await allWalletTransactions((page) =>
        walletApi.transactions({ ...txnParams(state), page, per_page: 100 }),
      );
      downloadCsv(
        `wallet-transactions-${new Date().toISOString().slice(0, 10)}.csv`,
        [
          "Date",
          "Transaction ID",
          "Wallet",
          "Affiliate",
          "Type",
          "Direction",
          "Description",
          "Commission",
          "Reason",
          "Amount (PKR)",
          "Balance after (PKR)",
          "Owed after (PKR)",
          "By",
        ],
        rows.map((t) => [
          formatDay(t.createdAt ?? ""),
          t.id,
          t.wallet?.id ?? "",
          t.wallet?.affiliate.name ?? "",
          TXN_TYPE_LABEL[t.type],
          t.direction,
          t.description,
          t.commission?.id ?? "",
          t.reason ?? "",
          t.direction === "credit" ? t.amount : -t.amount,
          t.balanceAfter,
          t.owedAfter,
          t.createdBy ?? "System",
        ]),
      );
      toast.success(`Exported ${rows.length} transactions.`);
    } catch {
      toast.error("Couldn't export transactions.");
    } finally {
      setExporting(false);
    }
  }

  if (list.error)
    return (
      <div className="rounded-xl border border-border bg-card py-10 shadow-card">
        <ErrorState
          title="We couldn't load transactions"
          description="Check your connection and try again."
          onRetry={list.refetch}
        />
      </div>
    );
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-card">
        <div role="radiogroup" aria-label="Transaction type" className="flex flex-wrap gap-1.5">
          {TXN_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="radio"
              aria-checked={state.type === f.id}
              onClick={() => onChange({ type: f.id })}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                state.type === f.id
                  ? "border-primary/40 bg-primary-soft text-foreground"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {f.id === "credit" ? (
                <ArrowDownLeft className="mr-1 inline size-3" />
              ) : f.id === "debit" ? (
                <ArrowUpRight className="mr-1 inline size-3" />
              ) : null}
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <SearchBox
            value={search}
            onChange={setSearch}
            label="Search transactions"
            placeholder="Search WTX/COM ID, affiliate, order, description or reason…"
          />
          <div className="grid grid-cols-1 gap-2 lg:flex">
            <FilterSelect
              label="Date"
              value={state.date}
              onChange={(date) => onChange({ date })}
              className="lg:w-[150px]"
              options={DATE_PRESETS}
            />
          </div>
          <div className="flex gap-2">
            {filtered || search ? (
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
        </div>
      </div>

      {data ? (
        <div
          className="grid grid-cols-3 gap-3 rounded-xl border border-border bg-card px-5 py-3 text-sm shadow-card"
          aria-live="polite"
        >
          <div>
            <p className="text-xs text-muted-foreground">Transactions</p>
            <p className="tabular font-semibold">{formatNumber(data.pagination.total)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Credits</p>
            <p className="tabular font-semibold text-success">+{money(data.sums.credits)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Debits</p>
            <p className="tabular font-semibold">−{money(data.sums.debits)}</p>
          </div>
        </div>
      ) : null}

      <div
        className={cn(
          "overflow-hidden rounded-xl border border-border bg-card shadow-card transition-opacity",
          list.refreshing && "opacity-60",
        )}
      >
        {list.loading ? (
          <LoadingState rows={8} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            icon={<WalletIcon className="size-5" />}
            title={filtered ? "No transactions match your filters" : "No transactions yet"}
            description={
              filtered
                ? "Try a different search or filter."
                : "Commission credits, reversals and adjustments appear here."
            }
            action={
              filtered ? (
                <Button variant="outline" size="sm" onClick={onReset}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <TransactionsTable rows={data.items} showOwner showBalance />
        )}
      </div>
      {data && data.pagination.total > 0 ? (
        <AdminPagination
          label="Transactions pagination"
          page={data.pagination.page}
          pageCount={data.pagination.totalPages}
          pageSize={state.pageSize}
          pageSizes={WALLET_PAGE_SIZES}
          total={data.pagination.total}
          onPageChange={(page) => onChange({ page })}
          onPageSizeChange={(pageSize) => onChange({ pageSize })}
        />
      ) : null}
      <p className="text-xs text-muted-foreground">
        The ledger is append-only: a mistake is corrected with a new transaction, never by editing
        or deleting one.
      </p>
    </div>
  );
}

// --- Page ------------------------------------------------------------------------------

const VIEWS: { id: WalletsView; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "balances", label: "Wallet balances" },
  { id: "transactions", label: "Wallet transactions" },
];

export function WalletsPage({
  view,
  balances,
  transactions,
  onView,
  onBalances,
  onTransactions,
  onReset,
}: {
  view: WalletsView;
  balances: WalletListState;
  transactions: TxnListState;
  onView: (view: WalletsView) => void;
  onBalances: (p: Partial<WalletListState>) => void;
  onTransactions: (p: Partial<TxnListState>) => void;
  onReset: () => void;
}) {
  const titles: Record<WalletsView, { title: string; description: string }> = {
    overview: {
      title: "Wallets",
      description: "Every affiliate's balance, built from real commission events.",
    },
    balances: {
      title: "Wallet balances",
      description: "What each affiliate holds right now.",
    },
    transactions: {
      title: "Wallet transactions",
      description: "Every credit and debit across all wallets.",
    },
  };
  return (
    <PageContainer>
      <PageHeader title={titles[view].title} description={titles[view].description} />
      <div
        role="tablist"
        aria-label="Wallet views"
        className="mb-5 flex gap-1 overflow-x-auto border-b border-border scrollbar-slim"
      >
        {VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            role="tab"
            aria-selected={view === v.id}
            onClick={() => onView(v.id)}
            className={cn(
              "-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              view === v.id
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {v.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" aria-label={titles[view].title}>
        {view === "overview" ? <OverviewView /> : null}
        {view === "balances" ? (
          <BalancesView state={balances} onChange={onBalances} onReset={onReset} />
        ) : null}
        {view === "transactions" ? (
          <TransactionsView state={transactions} onChange={onTransactions} onReset={onReset} />
        ) : null}
      </div>
    </PageContainer>
  );
}
