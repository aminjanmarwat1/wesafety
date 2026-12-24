import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BadgeCheck,
  CircleAlert,
  Coins,
  Gift,
  Undo2,
  SlidersHorizontal,
  Wallet,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useCan } from "@/hooks/useCan";
import { useSalesWallet } from "@/hooks/useSalesAgentPortal";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { WalletSummary, WalletTxnStatus, WalletTxnType } from "@/api/sales";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { AdminPagination } from "../../admin/common/AdminPagination";
import { ChartCard, Legend } from "../../affiliate/dashboard/AffiliateCharts";
import { longDate } from "../customers/customerMeta";
import { orderDateTime } from "../orders/orderMeta";
import { RequestPayoutSheet } from "./RequestPayoutSheet";

const TYPE: Record<WalletTxnType, { label: string; icon: typeof Coins }> = {
  commission: { label: "Commission", icon: Coins },
  payout: { label: "Payout", icon: ArrowUpRight },
  refund: { label: "Refund", icon: Undo2 },
  adjustment: { label: "Adjustment", icon: SlidersHorizontal },
  reward: { label: "Reward", icon: Gift },
};
const STATUS: Record<
  WalletTxnStatus,
  { label: string; tone: "success" | "warning" | "info" | "neutral" | "danger" }
> = {
  completed: { label: "Completed", tone: "success" },
  pending: { label: "Pending", tone: "warning" },
  processing: { label: "Processing", tone: "info" },
  reversed: { label: "Reversed", tone: "neutral" },
  rejected: { label: "Rejected", tone: "danger" },
};

const th =
  "whitespace-nowrap px-4 py-3 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground first:pl-5 last:pr-5";
const td = "px-4 py-3 align-middle first:pl-5 last:pr-5";
const axis = { fontSize: 11, fill: "var(--color-subtle-foreground)" };
const signed = (v: number) => `${v < 0 ? "−" : "+"} ${formatCurrency(Math.abs(v))}`;

function Stat({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: string;
  hint: ReactNode;
  icon: ReactNode;
}) {
  return (
    <div className="min-w-0 border-t border-border pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
      <p className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground [&_svg]:size-3.5">
        {icon}
        {label}
      </p>
      <p className="tabular mt-1.5 text-xl font-semibold tracking-[-0.01em]">{value}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

/** `onRequest` is left out when the role may not request payouts (Stage 1.3.4). */
function Balance({ w, onRequest }: { w: WalletSummary; onRequest?: (() => void) | undefined }) {
  return (
    <section aria-label="Balance" className="rounded-xl border border-border bg-card p-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.4fr_1fr_1fr_1fr] lg:items-center">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
            Available Balance
          </p>
          <p className="tabular mt-1.5 text-[2.5rem] font-semibold leading-none tracking-[-0.03em] text-primary">
            {formatCurrency(w.available)}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {onRequest ? (
              <Button onClick={onRequest} disabled={!w.eligible}>
                <ArrowUpRight className="size-4" />
                Request Payout
              </Button>
            ) : null}
            {w.processing > 0 ? (
              <Link to="/sales-agent/payouts" className="text-xs text-primary hover:underline">
                {formatCurrency(w.processing)} payout in progress
              </Link>
            ) : null}
          </div>
        </div>
        <Stat
          label="Pending"
          value={formatCurrency(w.pending)}
          hint="Credited after the 7-day pending period"
          icon={<CircleAlert />}
        />
        <Stat
          label="Lifetime Commission"
          value={formatCurrency(w.lifetime)}
          hint={`Earned since your wallet opened · ${longDate(w.openedAt)}`}
          icon={<Coins />}
        />
        <Stat
          label="Total Paid"
          value={formatCurrency(w.paid)}
          hint={`${w.transactions.filter((t) => t.type === "payout" && t.status === "completed").length} payouts to you`}
          icon={<Wallet />}
        />
      </div>
    </section>
  );
}

function EarningsChart({ w }: { w: WalletSummary }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart
        data={w.series}
        margin={{ left: 0, right: 4, top: 8, bottom: 0 }}
        barCategoryGap="30%"
      >
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axis} minTickGap={24} />
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={axis}
          width={40}
          tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 100) / 10}K` : String(v))}
        />
        <Tooltip
          contentStyle={{
            borderRadius: 10,
            border: "1px solid var(--color-border)",
            background: "var(--color-card)",
            color: "var(--color-card-foreground)",
            fontSize: 12,
          }}
          cursor={{ fill: "var(--color-surface)" }}
          formatter={(v: number, name: string) => [formatCurrency(v), name]}
        />
        <Bar dataKey="credited" name="Credited" stackId="c" fill="var(--color-chart-1)" />
        <Bar
          dataKey="pending"
          name="Pending"
          stackId="c"
          fill="var(--color-chart-4)"
          radius={[3, 3, 0, 0]}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

function Eligibility({ w, onRequest }: { w: WalletSummary; onRequest?: (() => void) | undefined }) {
  return (
    <section
      aria-labelledby="eligibility-title"
      className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-5"
    >
      <h2 id="eligibility-title" className="text-sm font-semibold">
        Payout Eligibility
      </h2>
      <p className="text-xs text-muted-foreground">What you can withdraw right now.</p>
      <dl className="mt-4 divide-y divide-border/70 text-sm">
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-muted-foreground">Minimum Payout</dt>
          <dd className="tabular font-semibold">{formatCurrency(w.minimumPayout)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-muted-foreground">Available Amount</dt>
          <dd className="tabular font-semibold">{formatCurrency(w.available)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-muted-foreground">Eligibility</dt>
          <dd>
            {w.eligible ? (
              <span className="inline-flex items-center gap-1 text-sm font-medium text-success">
                <BadgeCheck className="size-4" />
                Eligible
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-sm font-medium text-warning">
                <CircleAlert className="size-4" />
                Not eligible
              </span>
            )}
          </dd>
        </div>
      </dl>
      <p
        className={cn(
          "mt-1 rounded-lg px-3 py-2 text-xs",
          w.eligible ? "bg-success-soft text-foreground" : "bg-warning-soft text-foreground",
        )}
      >
        {w.eligibility}
      </p>
      <div className="mt-4 space-y-1.5 text-xs text-muted-foreground">
        {w.methods.map((m) => (
          <p key={m.id} className="flex justify-between gap-2">
            <span>
              {m.label} · {m.detail}
            </span>
            <span>{m.eta}</span>
          </p>
        ))}
      </div>
      {onRequest ? (
        <Button className="mt-5 w-full" onClick={onRequest} disabled={!w.eligible}>
          <ArrowUpRight className="size-4" />
          Request Payout
        </Button>
      ) : null}
    </section>
  );
}

const FILTERS: (WalletTxnType | "all")[] = [
  "all",
  "commission",
  "payout",
  "refund",
  "adjustment",
  "reward",
];

function Transactions({ w }: { w: WalletSummary }) {
  const [type, setType] = useState<WalletTxnType | "all">("all");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const rows = type === "all" ? w.transactions : w.transactions.filter((t) => t.type === type);
  const pageCount = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(page, pageCount);
  return (
    <section
      aria-labelledby="txn-title"
      className="min-w-0 rounded-xl border border-border bg-card"
    >
      <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="txn-title" className="text-sm font-semibold">
            Transactions
          </h2>
          <p className="text-xs text-muted-foreground">
            Every credit and payout in your wallet, newest first.
          </p>
        </div>
        <div
          role="group"
          aria-label="Transaction type"
          className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-border bg-surface p-0.5 scrollbar-slim"
        >
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={type === f}
              onClick={() => {
                setType(f);
                setPage(1);
              }}
              className={cn(
                "h-8 shrink-0 rounded-md px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                type === f
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {f === "all" ? "All" : TYPE[f].label}
            </button>
          ))}
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="py-8">
          <EmptyState
            title="No transactions of this type"
            description="They'll appear here when they happen."
          />
        </div>
      ) : (
        <>
          {/* "relative" keeps sr-only text inside the scroll box on narrow screens. */}
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[980px] text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className={th}>Transaction ID</th>
                  <th className={th}>Type</th>
                  <th className={th}>Description</th>
                  <th className={cn(th, "text-right")}>Amount</th>
                  <th className={cn(th, "text-right")}>Balance</th>
                  <th className={th}>Status</th>
                  <th className={th}>Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {rows.slice((current - 1) * size, current * size).map((t) => {
                  const Icon = TYPE[t.type].icon;
                  const credit = t.amount > 0;
                  const muted = t.status === "reversed";
                  return (
                    <tr key={t.id} className="transition-colors hover:bg-surface">
                      <td className={cn(td, "whitespace-nowrap font-mono text-xs")}>{t.id}</td>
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
                            {t.type === "commission" && credit ? (
                              <ArrowDownLeft className="size-3.5" />
                            ) : (
                              <Icon className="size-3.5" />
                            )}
                          </span>
                          {TYPE[t.type].label}
                        </span>
                      </td>
                      <td className={cn(td, "max-w-[360px]")}>
                        {t.commissionId ? (
                          <Link
                            to="/sales-agent/commissions"
                            search={{ commission: t.commissionId }}
                            className="block truncate font-medium hover:text-primary"
                          >
                            {t.description}
                          </Link>
                        ) : (
                          <span className="block truncate font-medium">{t.description}</span>
                        )}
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
                          muted
                            ? "text-muted-foreground line-through"
                            : credit
                              ? "text-success"
                              : "text-foreground",
                          t.status === "pending" && "opacity-60",
                        )}
                      >
                        {signed(t.amount)}
                      </td>
                      <td className={cn(td, "tabular whitespace-nowrap text-right")}>
                        {t.balance === null ? (
                          <span className="text-xs text-muted-foreground">
                            {t.status === "pending" ? "Not yet credited" : "—"}
                          </span>
                        ) : (
                          formatCurrency(t.balance)
                        )}
                      </td>
                      <td className={td}>
                        <ToneBadge tone={STATUS[t.status].tone} label={STATUS[t.status].label} />
                      </td>
                      <td className={cn(td, "whitespace-nowrap text-xs text-muted-foreground")}>
                        {orderDateTime(t.date)}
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
              page={current}
              pageCount={pageCount}
              pageSize={size}
              pageSizes={[20, 50, 100]}
              total={rows.length}
              onPageChange={setPage}
              onPageSizeChange={(s) => {
                setSize(s);
                setPage(1);
              }}
            />
          </div>
        </>
      )}
    </section>
  );
}

export function WalletPage() {
  const q = useSalesWallet();
  const w = q.data;
  const [requesting, setRequesting] = useState(false);
  // Stage 1.3.4: buttons follow the role's permissions (the API enforces them).
  const canRequest = useCan()("sales_payouts.request");
  const request = canRequest ? () => setRequesting(true) : undefined;
  return (
    <PageContainer>
      <PageHeader
        title="Wallet"
        description="Your commission balance, rewards and payouts."
        actions={
          request ? (
            <Button className="h-9" onClick={request} disabled={!w?.eligible}>
              <ArrowUpRight className="size-4" />
              Request Payout
            </Button>
          ) : undefined
        }
      />
      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load your wallet"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : !w ? (
        <div className="space-y-6" aria-busy="true">
          <Skeleton className="h-40 rounded-xl" />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Skeleton className="h-80 rounded-xl lg:col-span-2" />
            <Skeleton className="h-80 rounded-xl" />
          </div>
          <Skeleton className="h-96 rounded-xl" />
        </div>
      ) : (
        <div className="space-y-6">
          <Balance w={w} onRequest={request} />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="min-w-0 lg:col-span-2">
              <ChartCard
                title="Commission Earnings"
                description={`Commission by sale date since ${longDate(w.openedAt)}`}
                total={formatCurrency(w.lifetime)}
                loading={false}
                legend={
                  <Legend
                    items={[
                      { label: "Credited", color: "var(--color-chart-1)" },
                      { label: "Pending", color: "var(--color-chart-4)" },
                    ]}
                  />
                }
              >
                <EarningsChart w={w} />
              </ChartCard>
            </div>
            <Eligibility w={w} onRequest={request} />
          </div>
          <Transactions w={w} />
        </div>
      )}
      <RequestPayoutSheet open={requesting} onClose={() => setRequesting(false)} />
    </PageContainer>
  );
}
