import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowDownLeft,
  Banknote,
  CheckCircle2,
  Clock,
  History,
  Hourglass,
  RotateCcw,
  SlidersHorizontal,
  Undo2,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import type { WalletDetail, WalletTxnType } from "@/api/wallet";
import { useMyWallet, useMyWalletTransactions } from "@/hooks/useWallet";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { AdminPagination } from "../../admin/common/AdminPagination";
import { money } from "../../admin/wallets/walletMeta";
import { shortDate } from "../commissions/commissionMeta";
import { ChartCard, Legend, WalletBalanceChart } from "../dashboard/AffiliateCharts";
import { RequestPayoutDrawer } from "../payouts/RequestPayoutDrawer";
import { whenLabel } from "../dashboard/affiliateMeta";
import { WALLET_TABS, type WalletQuery } from "./walletTabs";

const TYPE_ICON: Record<WalletTxnType, typeof Wallet> = {
  commission_available: ArrowDownLeft,
  commission_reversal: Undo2,
  commission_reinstatement: RotateCcw,
  manual_adjustment: SlidersHorizontal,
  payout: Banknote,
  payout_reversal: Banknote,
};

const TYPE_LABEL: Record<WalletTxnType, string> = {
  commission_available: "Commission",
  commission_reversal: "Reversal",
  commission_reinstatement: "Reinstated",
  manual_adjustment: "Adjustment",
  payout: "Payout",
  payout_reversal: "Payout reversal",
};

const STATUS: Record<
  "completed" | "pending" | "failed",
  { label: string; tone: "success" | "warning" | "danger" }
> = {
  completed: { label: "Completed", tone: "success" },
  pending: { label: "Pending", tone: "warning" },
  failed: { label: "Failed", tone: "danger" },
};

const th =
  "whitespace-nowrap px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground";
const thNum = cn(th, "text-right");
const td = "px-3 py-3 align-middle";
const tdNum = cn(td, "tabular text-right");

function BalanceCard({ d, onRequest }: { d: WalletDetail; onRequest: () => void }) {
  const w = d.wallet;
  const stat = "min-w-0 py-1 sm:px-6 sm:first:pl-0";
  return (
    <section
      aria-labelledby="balance-title"
      className="rounded-2xl border border-border bg-card p-6 sm:p-8"
    >
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p
            id="balance-title"
            className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground"
          >
            <Wallet className="size-3.5 text-primary" />
            Available Balance
          </p>
          <p
            className="tabular mt-2 text-4xl font-semibold tracking-[-0.03em] text-foreground sm:text-metric-lg"
            data-testid="wallet-available"
          >
            {money(w.available)}
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Commissions are credited here when their {d.validationDays}-day validation period ends.
          </p>
          {w.amountOwed > 0 ? (
            <p className="mt-2 rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning-foreground">
              {money(w.amountOwed)} is owed after a refund reversed more than your balance —
              it&apos;s recovered from your next commissions.
            </p>
          ) : null}
          {w.status === "on_hold" ? (
            <p className="mt-2 text-xs text-warning-foreground">
              Your wallet is on hold — commissions are still credited, but payouts are paused.
              Contact TST for details.
            </p>
          ) : null}
        </div>
        <Button
          disabled={w.status !== "active"}
          className="self-start lg:self-auto"
          title={
            w.status !== "active" ? "Payouts are paused while your wallet is on hold" : undefined
          }
          onClick={onRequest}
        >
          <Banknote className="size-4" />
          Request Payout
        </Button>
      </div>
      <dl className="mt-8 grid grid-cols-1 gap-4 border-t border-border pt-6 sm:grid-cols-3 sm:gap-y-4 lg:grid-cols-5 lg:gap-0 sm:divide-x sm:divide-border">
        <div className={stat}>
          <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Clock className="size-3.5 text-subtle-foreground" />
            Pending
          </dt>
          <dd
            className="tabular mt-1 text-xl font-semibold tracking-[-0.01em]"
            data-testid="wallet-pending"
          >
            {money(w.pending)}
          </dd>
          <dd className="text-[11px] text-muted-foreground">
            In the {d.validationDays}-day validation period
          </dd>
        </div>
        <div className={stat}>
          <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <History className="size-3.5 text-subtle-foreground" />
            Lifetime Earned
          </dt>
          <dd
            className="tabular mt-1 text-xl font-semibold tracking-[-0.01em]"
            data-testid="wallet-earned"
          >
            {money(w.lifetimeEarned)}
          </dd>
          <dd className="text-[11px] text-muted-foreground">
            {w.createdAt ? `Since ${shortDate(w.createdAt)}` : "Commissions credited"}
          </dd>
        </div>
        <div className={stat}>
          <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Undo2 className="size-3.5 text-subtle-foreground" />
            Lifetime Reversed
          </dt>
          <dd
            className="tabular mt-1 text-xl font-semibold tracking-[-0.01em]"
            data-testid="wallet-reversed"
          >
            {money(w.lifetimeReversed)}
          </dd>
          <dd className="text-[11px] text-muted-foreground">Refunded or voided commissions</dd>
        </div>
        <div className={stat}>
          <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <CheckCircle2 className="size-3.5 text-subtle-foreground" />
            Lifetime Paid
          </dt>
          <dd
            className="tabular mt-1 text-xl font-semibold tracking-[-0.01em]"
            data-testid="wallet-paid"
          >
            {money(w.lifetimePaid)}
          </dd>
          <dd className="text-[11px] text-muted-foreground">Sent to your account</dd>
        </div>
        <div className={stat}>
          <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Hourglass className="size-3.5 text-subtle-foreground" />
            In Payouts
          </dt>
          <dd
            className="tabular mt-1 text-xl font-semibold tracking-[-0.01em]"
            data-testid="wallet-reserved"
          >
            {money(w.reserved)}
          </dd>
          <dd className="text-[11px] text-muted-foreground">
            <Link
              to="/affiliate/payouts"
              className="outline-none hover:text-primary focus-visible:underline"
            >
              Reserved by open requests
            </Link>
          </dd>
        </div>
      </dl>
    </section>
  );
}

function PendingCard({ d }: { d: WalletDetail }) {
  return (
    <section
      aria-labelledby="pending-title"
      className="flex flex-col rounded-xl border border-border bg-card p-5 shadow-card"
    >
      <h2 id="pending-title" className="text-sm font-semibold">
        Pending commissions
      </h2>
      <p className="text-xs text-muted-foreground">
        Credited to your available balance automatically when validation ends.
      </p>
      {d.pendingItems.length === 0 ? (
        <div className="flex flex-1 items-center py-6">
          <EmptyState title="Nothing pending" description="New commissions appear here first." />
        </div>
      ) : (
        <ul className="mt-3 flex-1 divide-y divide-border text-sm">
          {d.pendingItems.slice(0, 6).map((p) => (
            <li key={p.commission} className="flex items-center justify-between gap-3 py-2.5">
              <span className="min-w-0">
                <Link
                  to="/affiliate/commissions"
                  search={{ c: p.commission }}
                  className="block truncate font-medium outline-none hover:text-primary focus-visible:underline"
                >
                  {p.course ?? p.commission}
                </Link>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {p.commission} · available {p.releasesAt ? shortDate(p.releasesAt) : "—"}
                </span>
              </span>
              <span className="tabular whitespace-nowrap font-semibold">{money(p.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex items-center justify-between border-t border-border pt-3 text-sm">
        <span className="text-muted-foreground">Total pending</span>
        <span className="tabular font-semibold">{money(d.wallet.pending)}</span>
      </div>
    </section>
  );
}

export function WalletPage({
  state,
  onChange,
}: {
  state: WalletQuery;
  onChange: (patch: Partial<WalletQuery>) => void;
}) {
  const q = useMyWallet();
  const d = q.data;
  const txns = useMyWalletTransactions({
    type: state.type === "all" ? undefined : state.type,
    page: state.page,
    per_page: state.pageSize,
  });
  const t = txns.data;
  const counts = t?.counts ?? d?.counts;
  const [requestOpen, setRequestOpen] = useState(false);

  return (
    <PageContainer>
      <PageHeader
        title="Wallet"
        description="Your available balance, pending commissions and every wallet transaction."
        actions={
          <Button asChild variant="outline" className="h-9">
            <Link to="/affiliate/commissions">View commissions</Link>
          </Button>
        }
      />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load your wallet"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : !d ? (
        <div className="space-y-5" aria-busy="true" aria-label="Loading your wallet">
          <Skeleton className="h-64 rounded-2xl" />
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            <Skeleton className="h-80 rounded-xl xl:col-span-2" />
            <Skeleton className="h-80 rounded-xl" />
          </div>
          <Skeleton className="h-96 rounded-xl" />
        </div>
      ) : (
        <div className="space-y-5" aria-busy={q.fetching}>
          <BalanceCard d={d} onRequest={() => setRequestOpen(true)} />

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            <div className="xl:col-span-2">
              <ChartCard
                title="Wallet Balance Over Time"
                description="Your available balance and pending commissions at the end of each day · last 90 days"
                loading={false}
                legend={
                  <Legend
                    items={[
                      { label: "Available balance", color: "var(--color-chart-1)" },
                      {
                        label: "Pending (in validation)",
                        color: "var(--color-chart-4)",
                        line: true,
                      },
                    ]}
                  />
                }
              >
                <WalletBalanceChart data={d.series} />
              </ChartCard>
            </div>
            <PendingCard d={d} />
          </div>

          <section
            aria-labelledby="wallet-txns-title"
            className="rounded-xl border border-border bg-card shadow-card"
          >
            <div className="border-b border-border px-5 py-4">
              <h2 id="wallet-txns-title" className="text-sm font-semibold">
                Wallet transactions
              </h2>
              <p className="text-xs text-muted-foreground">
                Every credit and debit, newest first. A refund reverses only what was credited —
                earlier entries are never changed.
              </p>
            </div>
            <div
              role="tablist"
              aria-label="Transaction type"
              className="flex gap-1 overflow-x-auto border-b border-border px-3 scrollbar-slim"
            >
              {WALLET_TABS.map((f) => {
                const active = state.type === f.value;
                return (
                  <button
                    key={f.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onChange({ type: f.value })}
                    className={cn(
                      "-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "border-primary text-foreground"
                        : "border-transparent text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {f.label}
                    <span
                      className={cn(
                        "tabular rounded-full px-1.5 text-[11px]",
                        active ? "bg-primary-soft text-primary" : "bg-muted text-muted-foreground",
                      )}
                    >
                      {formatNumber(counts?.[f.value] ?? 0)}
                    </span>
                  </button>
                );
              })}
            </div>
            {txns.error ? (
              <div className="py-8">
                <ErrorState title="We couldn't load your transactions" onRetry={txns.refetch} />
              </div>
            ) : !t ? (
              <div className="space-y-2 p-5" aria-busy="true">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : t.items.length === 0 ? (
              <div className="py-8">
                <EmptyState
                  title={
                    state.type === "all"
                      ? "No wallet transactions yet"
                      : "No transactions of this type"
                  }
                  description={
                    state.type === "all"
                      ? "Your first commission appears here when its validation period ends."
                      : "Try another filter."
                  }
                />
              </div>
            ) : (
              <>
                <div
                  className={cn(
                    "overflow-x-auto transition-opacity",
                    txns.refreshing && "opacity-60",
                  )}
                >
                  <table className="w-full min-w-[960px] text-sm">
                    <thead className="bg-surface/60">
                      <tr>
                        <th className={th}>Date</th>
                        <th className={th}>Type</th>
                        <th className={th}>Description</th>
                        <th className={th}>Reference</th>
                        <th className={thNum}>Amount</th>
                        <th className={thNum}>Balance</th>
                        <th className={th}>Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {t.items.map((row) => {
                        const Icon = TYPE_ICON[row.type];
                        const credit = row.direction === "credit";
                        const s = STATUS[row.status];
                        return (
                          <tr key={row.id} className="transition-colors hover:bg-surface/50">
                            <td
                              className={cn(td, "whitespace-nowrap text-xs text-muted-foreground")}
                            >
                              {row.createdAt ? whenLabel(row.createdAt) : "—"}
                              <span className="block font-mono text-[11px]">{row.id}</span>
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
                                {TYPE_LABEL[row.type]}
                                <span className="sr-only">{credit ? "(credit)" : "(debit)"}</span>
                              </span>
                            </td>
                            <td className={cn(td, "max-w-[360px]")}>
                              <span className="line-clamp-2 text-muted-foreground">
                                {row.description}
                              </span>
                            </td>
                            <td className={cn(td, "whitespace-nowrap")}>
                              {row.commission ? (
                                <Link
                                  to="/affiliate/commissions"
                                  search={{ c: row.commission.id }}
                                  className="rounded-sm font-mono text-xs outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  {row.commission.id}
                                </Link>
                              ) : (
                                <span className="text-xs text-muted-foreground">
                                  {row.reason ?? "—"}
                                </span>
                              )}
                            </td>
                            <td
                              className={cn(
                                tdNum,
                                "whitespace-nowrap font-semibold",
                                credit ? "text-success" : "text-foreground",
                              )}
                            >
                              {credit ? "+" : "−"}
                              {money(row.amount)}
                            </td>
                            <td className={cn(tdNum, "whitespace-nowrap")}>
                              {money(row.balanceAfter)}
                              {row.owedAfter > 0 ? (
                                <span className="block text-[11px] text-warning-foreground">
                                  owes {money(row.owedAfter)}
                                </span>
                              ) : null}
                            </td>
                            <td className={td}>
                              <ToneBadge tone={s.tone} label={s.label} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="border-t border-border px-5 py-3">
                  <AdminPagination
                    label="Wallet transactions pagination"
                    page={t.pagination.page}
                    pageCount={t.pagination.totalPages}
                    pageSize={state.pageSize}
                    pageSizes={[20, 50, 100]}
                    total={t.pagination.total}
                    onPageChange={(page) => onChange({ page })}
                    onPageSizeChange={(pageSize) => onChange({ pageSize, page: 1 })}
                  />
                </div>
              </>
            )}
          </section>
        </div>
      )}
      <RequestPayoutDrawer open={requestOpen} onOpenChange={setRequestOpen} />
    </PageContainer>
  );
}
