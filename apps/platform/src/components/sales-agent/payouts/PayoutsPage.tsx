import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  CircleCheck,
  Clock,
  Eye,
  Loader,
  MoreHorizontal,
  Plus,
  SearchX,
  Wallet,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useCan } from "@/hooks/useCan";
import { useSalesMutations, useSalesPayouts } from "@/hooks/useSalesAgentPortal";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PayoutStatus } from "@/api/sales";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { longDate } from "../customers/customerMeta";
import { orderDateTime } from "../orders/orderMeta";
import { RequestPayoutSheet } from "../wallet/RequestPayoutSheet";
import { PayoutDrawer } from "./PayoutDrawer";
import { PAYOUT_STATUS, PAYOUT_STATUSES } from "./payoutMeta";

const th =
  "whitespace-nowrap px-4 py-3 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground first:pl-5 last:pr-5";
const td = "px-4 py-3 align-middle first:pl-5 last:pr-5";

export function PayoutsPage({
  selectedId,
  onSelect,
}: {
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const q = useSalesPayouts();
  const d = q.data;
  const k = d?.kpis;
  const { cancelPayout } = useSalesMutations();
  const [requesting, setRequesting] = useState(false);
  // Stage 1.3.4: buttons follow the role's permissions (the API enforces them).
  const canRequest = useCan()("sales_payouts.request");
  const [filter, setFilter] = useState<PayoutStatus | "all">("all");
  const [cancelling, setCancelling] = useState<string | null>(null);
  const rows = d ? (filter === "all" ? d.rows : d.rows.filter((r) => r.status === filter)) : [];

  async function cancel(id: string) {
    setCancelling(id);
    try {
      const r = await cancelPayout(id);
      toast.success("Payout request cancelled.", {
        description: `${r.id} · ${formatCurrency(r.amount)} is back in your wallet`,
      });
      if (selectedId === id) onSelect(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't cancel the request.");
    } finally {
      setCancelling(null);
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title="Payouts"
        description="Track your commission payout requests."
        actions={
          canRequest ? (
            <Button className="h-9" onClick={() => setRequesting(true)} disabled={!d?.eligible}>
              <Plus className="size-4" />
              Request Payout
            </Button>
          ) : undefined
        }
      />
      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load your payouts"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <div className="space-y-6" aria-busy={q.fetching}>
          <section
            aria-label="Payout summary"
            className="grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 xl:grid-cols-4"
          >
            <AdminKpiCard
              label="Available"
              value={formatCurrency(k?.available ?? 0)}
              hint="Wallet balance you can withdraw"
              icon={<Wallet />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Pending"
              value={formatCurrency(k?.pending ?? 0)}
              hint={
                k?.pendingCount
                  ? `${k.pendingCount} request under review`
                  : "No requests under review"
              }
              icon={<Clock />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Processing"
              value={formatCurrency(k?.processing ?? 0)}
              hint={
                k?.processingCount ? `${k.processingCount} being sent to you` : "Nothing on its way"
              }
              icon={<Loader />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Paid"
              value={formatCurrency(k?.paid ?? 0)}
              hint={
                k?.lastPaidAt
                  ? `${k.paidCount} payouts · last on ${longDate(k.lastPaidAt)}`
                  : "No payouts yet"
              }
              icon={<CircleCheck />}
              loading={q.loading}
              error={q.error}
            />
          </section>

          {d ? (
            <p
              className={cn(
                "flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-4 py-2.5 text-[13px]",
                d.eligible ? "bg-primary-soft/50" : "bg-warning-soft",
              )}
            >
              <span className="font-medium">
                {d.eligible ? "You can request a payout." : "Payout requests are paused."}
              </span>
              <span className="text-muted-foreground">{d.eligibility}</span>
              <Link to="/sales-agent/wallet" className="text-primary hover:underline">
                Go to wallet
              </Link>
            </p>
          ) : null}

          <section
            aria-labelledby="payouts-title"
            className="rounded-xl border border-border bg-card"
          >
            <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 id="payouts-title" className="text-sm font-semibold">
                  Payout requests
                </h2>
                <p className="text-xs text-muted-foreground">
                  Newest first · a request is reviewed, then sent to your bank or JazzCash.
                </p>
              </div>
              <div
                role="group"
                aria-label="Status"
                className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-border bg-surface p-0.5 scrollbar-slim"
              >
                {(["all", ...PAYOUT_STATUSES] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={filter === s}
                    onClick={() => setFilter(s)}
                    className={cn(
                      "h-8 shrink-0 rounded-md px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                      filter === s
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {s === "all" ? "All" : PAYOUT_STATUS[s].label}
                  </button>
                ))}
              </div>
            </div>

            {q.loading ? (
              <div className="space-y-3 p-5" aria-busy="true">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-11 w-full" />
                ))}
              </div>
            ) : rows.length === 0 ? (
              <div className="py-8">
                <EmptyState
                  icon={<SearchX className="size-5 text-muted-foreground" />}
                  title={
                    filter === "all"
                      ? "No payout requests yet"
                      : `No ${PAYOUT_STATUS[filter as PayoutStatus].label.toLowerCase()} payouts`
                  }
                  description="Request a payout when your wallet has at least PKR 5,000."
                />
              </div>
            ) : (
              /* "relative" keeps sr-only labels inside the scroll box on narrow screens. */
              <div className="relative overflow-x-auto">
                <table className="w-full min-w-[860px] text-sm">
                  <thead>
                    <tr className="border-b border-border">
                      <th className={th}>Payout ID</th>
                      <th className={cn(th, "text-right")}>Amount</th>
                      <th className={th}>Payment Method</th>
                      <th className={th}>Requested</th>
                      <th className={th}>Processed</th>
                      <th className={th}>Status</th>
                      <th className={cn(th, "text-right")}>
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {rows.map((r) => {
                      const st = PAYOUT_STATUS[r.status];
                      return (
                        <tr
                          key={r.id}
                          className={cn(
                            "cursor-pointer transition-colors hover:bg-surface",
                            selectedId === r.id && "bg-primary-soft/40",
                          )}
                          onClick={(e) => {
                            const t = e.target as HTMLElement;
                            if (!e.currentTarget.contains(t) || t.closest("button, a")) return;
                            onSelect(r.id);
                          }}
                        >
                          <td className={td}>
                            <button
                              type="button"
                              onClick={() => onSelect(r.id)}
                              aria-label={`Open payout ${r.id}`}
                              className="whitespace-nowrap rounded-sm font-mono text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/30"
                            >
                              {r.id}
                            </button>
                          </td>
                          <td
                            className={cn(
                              td,
                              "tabular whitespace-nowrap text-right font-semibold",
                              r.status === "rejected" && "text-muted-foreground line-through",
                            )}
                          >
                            {formatCurrency(r.amount)}
                          </td>
                          <td className={td}>
                            <span className="block whitespace-nowrap">{r.methodLabel}</span>
                            <span className="block text-xs text-muted-foreground">
                              {r.methodDetail}
                            </span>
                          </td>
                          <td className={cn(td, "whitespace-nowrap text-xs text-muted-foreground")}>
                            {orderDateTime(r.requestedAt)}
                          </td>
                          <td className={cn(td, "whitespace-nowrap text-xs text-muted-foreground")}>
                            {r.processedAt
                              ? orderDateTime(r.processedAt)
                              : `Expected ${r.eta.toLowerCase()}`}
                          </td>
                          <td className={td}>
                            <ToneBadge tone={st.tone} label={st.label} />
                          </td>
                          <td className={cn(td, "text-right")}>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="size-8 text-muted-foreground"
                                  aria-label={`Actions for ${r.id}`}
                                >
                                  <MoreHorizontal className="size-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-44">
                                <DropdownMenuItem onSelect={() => onSelect(r.id)}>
                                  <Eye className="size-4" />
                                  View details
                                </DropdownMenuItem>
                                {r.status === "pending" && canRequest ? (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      onSelect={() => void cancel(r.id)}
                                      disabled={cancelling === r.id}
                                      className="text-destructive focus:text-destructive"
                                    >
                                      <XCircle className="size-4" />
                                      Cancel request
                                    </DropdownMenuItem>
                                  </>
                                ) : null}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      <RequestPayoutSheet
        open={requesting}
        onClose={() => setRequesting(false)}
        onSubmitted={onSelect}
      />
      <PayoutDrawer
        id={selectedId}
        cancelling={cancelling !== null}
        onCancel={(id) => void cancel(id)}
        onClose={() => onSelect(null)}
      />
    </PageContainer>
  );
}
