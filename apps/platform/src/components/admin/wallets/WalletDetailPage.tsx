import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Lock,
  LockOpen,
  Search,
  SearchX,
  SlidersHorizontal,
  TrendingUp,
  Undo2,
  WalletCards,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer } from "@/components/layout/PageContainer";
import { DataCard } from "@/components/common/StatCard";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { allWalletTransactions, walletApi } from "@/api/wallet";
import { apiErrorMessage } from "@/hooks/useAffiliates";
import { useWalletDetail, useWalletMutations, useWalletTransactions } from "@/hooks/useWallet";
import { cn } from "@/lib/utils";
import { ReasonDialog } from "../affiliates/AffiliateDialogs";
import { useBreadcrumbLabel } from "../breadcrumbContext";
import { AdminPagination } from "../common/AdminPagination";
import { StudentAvatar } from "../students/StudentBits";
import { downloadCsv, formatDay } from "../students/studentMeta";
import { AdjustmentDialog, type AdjustTarget } from "./AdjustmentDialog";
import { TransactionsTable, WalletStatusBadge } from "./WalletBits";
import {
  HOLD_REASONS,
  TXN_FILTERS,
  TXN_TYPE_LABEL,
  WALLET_PAGE_SIZES,
  money,
  txnFilterParams,
  type TxnFilter,
} from "./walletMeta";

const compact = (v: number) =>
  new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v);

function Balance({
  label,
  value,
  hint,
  icon,
  emphasis,
}: {
  label: string;
  value: number;
  hint: string;
  icon: ReactNode;
  emphasis?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border bg-card p-5 shadow-card",
        emphasis ? "border-primary/40 ring-1 ring-primary/15" : "border-border",
      )}
    >
      <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
        {label}
        <span
          className={cn(
            "grid size-8 place-items-center rounded-lg",
            emphasis ? "bg-primary text-primary-foreground" : "bg-primary-soft text-primary",
          )}
        >
          {icon}
        </span>
      </div>
      <p
        className={cn(
          "tabular mt-3 font-semibold tracking-tight",
          emphasis ? "text-3xl" : "text-2xl",
        )}
      >
        {money(value)}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-right font-medium">{children}</dd>
    </div>
  );
}

function NotFound({ id }: { id: string }) {
  return (
    <div className="rounded-xl border border-border bg-card py-6 shadow-card">
      <EmptyState
        icon={<SearchX className="size-5" />}
        title="Wallet not found"
        description={`There's no wallet with ID ${id}.`}
        action={
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/wallets" search={{ view: "balances" }}>
              Back to wallet balances
            </Link>
          </Button>
        }
      />
    </div>
  );
}

export function WalletDetailPage({ id }: { id: string }) {
  const query = useWalletDetail(id);
  useBreadcrumbLabel(id, query.data ? query.data.wallet.affiliate.name : undefined);
  const { hold, release } = useWalletMutations();
  const [adjusting, setAdjusting] = useState<AdjustTarget | null>(null);
  const [holding, setHolding] = useState(false);
  const [filter, setFilter] = useState<TxnFilter>("all");
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState<number>(WALLET_PAGE_SIZES[0]);
  const [exporting, setExporting] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(text.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [text]);
  const params = { ...txnFilterParams(filter), search: search || undefined, page, per_page: size };
  const txns = useWalletTransactions(
    query.data ? query.data.wallet.id : null,
    params,
    Boolean(query.data),
  );

  if (query.loading)
    return (
      <PageContainer>
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-32 rounded-xl" />
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            {[0, 1, 2, 3].map((k) => (
              <Skeleton key={k} className="h-32 rounded-xl" />
            ))}
          </div>
          <Skeleton className="h-96 rounded-xl" />
        </div>
      </PageContainer>
    );
  if (query.notFound || (!query.data && !query.error))
    return (
      <PageContainer>
        <NotFound id={id} />
      </PageContainer>
    );
  if (query.error || !query.data)
    return (
      <PageContainer>
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <ErrorState onRetry={query.refetch} />
        </div>
      </PageContainer>
    );

  const d = query.data;
  const w = d.wallet;
  const can = d.can ?? { adjust: false, manage: false };
  const rec = d.reconciliation;

  async function exportStatement() {
    setExporting(true);
    try {
      const rows = await allWalletTransactions((p) =>
        walletApi.walletTransactions(w.id, {
          ...txnFilterParams(filter),
          search: search || undefined,
          page: p,
          per_page: 100,
        }),
      );
      downloadCsv(
        `${w.id}-statement-${new Date().toISOString().slice(0, 10)}.csv`,
        [
          "Date",
          "Transaction ID",
          "Type",
          "Direction",
          "Description",
          "Commission",
          "Reason",
          "Amount (PKR)",
          "Balance before (PKR)",
          "Balance after (PKR)",
          "Owed after (PKR)",
          "By",
        ],
        [...rows]
          .reverse()
          .map((t) => [
            formatDay(t.createdAt ?? ""),
            t.id,
            TXN_TYPE_LABEL[t.type],
            t.direction,
            t.description,
            t.commission?.id ?? "",
            t.reason ?? "",
            t.direction === "credit" ? t.amount : -t.amount,
            t.balanceBefore,
            t.balanceAfter,
            t.owedAfter,
            t.createdBy ?? "System",
          ]),
      );
      toast.success(`Statement exported (${rows.length} transactions).`);
    } catch {
      toast.error("Couldn't export the statement.");
    } finally {
      setExporting(false);
    }
  }

  async function doRelease() {
    try {
      await release(w.id);
      toast.success(`${w.affiliate.name}'s wallet is active again.`);
    } catch (error) {
      toast.error(apiErrorMessage(error, "Couldn't release the hold."));
    }
  }

  return (
    <PageContainer>
      <section className="mb-6 rounded-xl border border-border bg-card p-5 shadow-card sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <StudentAvatar id={w.affiliate.id} name={w.affiliate.name} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
                  {w.affiliate.name}
                </h1>
                <WalletStatusBadge status={w.status} />
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <span className="font-mono text-xs">{w.id}</span>
                <span>·</span>
                <span className="font-mono text-xs">{w.affiliate.code}</span>
                <span>· opened {formatDay(w.createdAt ?? "")}</span>
              </p>
              {w.status === "on_hold" && w.statusReason ? (
                <p className="mt-2 text-sm text-warning-foreground">On hold — {w.statusReason}</p>
              ) : null}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link to="/admin/wallets" search={{ view: "balances" }}>
                <ArrowLeft className="size-4" />
                All wallets
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/admin/affiliates/$id" params={{ id: w.affiliate.id }}>
                <ExternalLink className="size-4" />
                Affiliate profile
              </Link>
            </Button>
            {can.manage && w.status === "active" ? (
              <Button variant="outline" size="sm" onClick={() => setHolding(true)}>
                <Lock className="size-4" />
                Put on hold
              </Button>
            ) : null}
            {can.manage && w.status === "on_hold" ? (
              <Button variant="outline" size="sm" onClick={() => void doRelease()}>
                <LockOpen className="size-4" />
                Release hold
              </Button>
            ) : null}
            {can.adjust ? (
              <Button
                size="sm"
                onClick={() =>
                  setAdjusting({
                    id: w.id,
                    name: w.affiliate.name,
                    available: w.available,
                    owed: w.amountOwed,
                  })
                }
              >
                <SlidersHorizontal className="size-4" />
                Adjust balance
              </Button>
            ) : null}
          </div>
        </div>
      </section>

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Balance
          label="Available"
          value={w.available}
          hint={
            w.amountOwed > 0
              ? `Owes ${money(w.amountOwed)} from a reversal`
              : "Validated commissions"
          }
          icon={<WalletCards className="size-4" />}
          emphasis
        />
        <Balance
          label="Pending"
          value={w.pending}
          hint={`${d.pendingItems.length} in the ${d.validationDays}-day validation period`}
          icon={<Clock className="size-4" />}
        />
        <Balance
          label="Lifetime Earned"
          value={w.lifetimeEarned}
          hint="Commissions credited"
          icon={<TrendingUp className="size-4" />}
        />
        <Balance
          label="Lifetime Reversed"
          value={w.lifetimeReversed}
          hint="Refunds and voided commissions"
          icon={<Undo2 className="size-4" />}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="min-w-0 space-y-4 xl:col-span-2">
          <DataCard
            title="Balance history"
            description="Month-end available balance · last 12 months"
          >
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={d.series} margin={{ left: 0, right: 4, top: 8, bottom: 0 }}>
                <defs>
                  <linearGradient id="walletBalanceFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  vertical={false}
                  stroke="var(--color-border)"
                  strokeDasharray="3 3"
                />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 12, fill: "var(--color-muted-foreground)" }}
                  minTickGap={12}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 12, fill: "var(--color-muted-foreground)" }}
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
                <Area
                  type="stepAfter"
                  dataKey="balance"
                  name="Available"
                  stroke="var(--color-chart-1)"
                  strokeWidth={2}
                  fill="url(#walletBalanceFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </DataCard>

          <DataCard
            title="Pending releases"
            description="Commissions finishing validation — credited automatically"
            padded={false}
          >
            {d.pendingItems.length === 0 ? (
              <EmptyState title="Nothing pending" />
            ) : (
              <ul className="divide-y divide-border">
                {d.pendingItems.map((p) => (
                  <li
                    key={p.commission}
                    className="flex items-center justify-between gap-3 px-5 py-2.5"
                  >
                    <span className="min-w-0">
                      <Link
                        to="/admin/commissions/$id"
                        params={{ id: p.commission }}
                        className="block truncate font-mono text-xs outline-none hover:text-primary hover:underline focus-visible:underline"
                      >
                        {p.commission} · {p.order}
                      </Link>
                      <span className="block truncate text-xs text-muted-foreground">
                        {p.course ? `${p.course} · ` : ""}available {formatDay(p.releasesAt ?? "")}
                      </span>
                    </span>
                    <span className="tabular text-sm font-semibold">{money(p.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </DataCard>
        </div>

        <div className="min-w-0 space-y-4">
          {w.status === "on_hold" ? (
            <section className="rounded-xl border border-warning/30 bg-warning-soft/60 p-5">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <Lock className="size-4" /> Wallet on hold
              </p>
              <p className="mt-1 text-sm text-foreground">{w.statusReason ?? "No reason given."}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {w.statusChangedBy ?? "Staff"} · {formatDay(w.statusChangedAt ?? "")} · commissions
                are still credited; payouts will be blocked.
              </p>
            </section>
          ) : null}

          <DataCard title="Account">
            <dl>
              <Row label="Affiliate">{w.affiliate.name}</Row>
              <Row label="Partner code">{w.affiliate.code}</Row>
              <Row label="Email">{w.affiliate.email ?? "—"}</Row>
              <Row label="Affiliate status">
                <span className="capitalize">{w.affiliate.status}</span>
              </Row>
              <Row label="Currency">{w.currency}</Row>
              <Row label="In open payouts">{money(w.reserved)}</Row>
              <Row label="Lifetime paid">{money(w.lifetimePaid)}</Row>
              <Row label="Amount owed">{money(w.amountOwed)}</Row>
              <Row label="Opened">{formatDay(w.createdAt ?? "")}</Row>
            </dl>
          </DataCard>

          {rec ? (
            <section
              className={cn(
                "rounded-xl border p-5",
                rec.ok
                  ? "border-border bg-card shadow-card"
                  : "border-destructive/30 bg-destructive-soft",
              )}
              aria-label="Ledger check"
            >
              <p className="flex items-center gap-2 text-sm font-semibold">
                {rec.ok ? (
                  <CheckCircle2 className="size-4 text-success" />
                ) : (
                  <AlertTriangle className="size-4 text-destructive" />
                )}
                {rec.ok ? "Ledger reconciles" : "Ledger mismatch"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {rec.ok
                  ? `${d.ledger.transactions} transactions add up to the balance: ${money(d.ledger.credits)} in, ${money(d.ledger.debits)} out.`
                  : "The balance doesn't match its ledger — nothing was changed automatically."}
              </p>
              {!rec.ok ? (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-destructive">
                  {rec.issues.slice(0, 5).map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          <p className="px-1 text-xs text-muted-foreground">
            Balances change only through commissions (available, refunded, voided, restored) and
            Super Admin adjustments; payout requests reserve money until it&apos;s paid or returned.
          </p>
        </div>
      </div>
      <div className="mt-4 min-w-0">
        <DataCard
          title="Transaction history"
          description={`${d.counts.all} transactions · ${d.counts.commission_available} commissions, ${d.counts.commission_reversal} reversals, ${d.counts.commission_reinstatement} reinstated, ${d.counts.manual_adjustment} adjustments`}
          padded={false}
          actions={
            <Button
              size="sm"
              variant="outline"
              onClick={() => void exportStatement()}
              disabled={exporting || !txns.data?.pagination.total}
            >
              <Download className="size-4" />
              Statement
            </Button>
          }
        >
          <div className="flex flex-col gap-3 border-b border-border px-5 py-3 lg:flex-row lg:items-center lg:justify-between">
            <div role="radiogroup" aria-label="Transaction type" className="flex flex-wrap gap-1.5">
              {TXN_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  role="radio"
                  aria-checked={filter === f.id}
                  onClick={() => {
                    setFilter(f.id);
                    setPage(1);
                  }}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    filter === f.id
                      ? "border-primary/40 bg-primary-soft text-foreground"
                      : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="relative lg:w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Search…"
                aria-label="Search wallet transactions"
                className="h-9 bg-surface pl-9"
              />
            </div>
          </div>
          {txns.loading ? (
            <LoadingState rows={5} />
          ) : !txns.data || txns.data.items.length === 0 ? (
            <EmptyState title="No transactions here" description="Try another type or search." />
          ) : (
            <div className={cn("transition-opacity", txns.refreshing && "opacity-60")}>
              <TransactionsTable rows={txns.data.items} showBalance />
              {txns.data.pagination.total > WALLET_PAGE_SIZES[0] ? (
                <div className="border-t border-border px-5 py-3">
                  <AdminPagination
                    label="Wallet transactions pagination"
                    page={txns.data.pagination.page}
                    pageCount={txns.data.pagination.totalPages}
                    pageSize={size}
                    pageSizes={WALLET_PAGE_SIZES}
                    total={txns.data.pagination.total}
                    onPageChange={setPage}
                    onPageSizeChange={(n) => {
                      setSize(n);
                      setPage(1);
                    }}
                  />
                </div>
              ) : null}
            </div>
          )}
        </DataCard>
      </div>

      {d.adjustment ? (
        <AdjustmentDialog
          wallet={adjusting}
          reasons={d.adjustment.reasons}
          max={d.adjustment.max}
          onClose={() => setAdjusting(null)}
        />
      ) : null}
      <ReasonDialog
        target={holding ? { id: w.id, name: w.affiliate.name } : null}
        title={`Put ${w.affiliate.name}'s wallet on hold?`}
        description="Commissions keep being credited; payouts will be blocked until you release the hold."
        reasons={HOLD_REASONS}
        confirmLabel="Put on hold"
        onClose={() => setHolding(false)}
        onConfirm={async (reason) => {
          await hold(w.id, reason);
          toast.success(`${w.affiliate.name}'s wallet is on hold.`);
        }}
      />
    </PageContainer>
  );
}
