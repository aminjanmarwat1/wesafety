import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Clock, Coins, Search, SearchX, Wallet, WalletCards, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useSalesCommissions } from "@/hooks/useSalesAgentPortal";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CommissionsQuery } from "@/api/sales";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { AdminPagination } from "../../admin/common/AdminPagination";
import { DateRangeFilter } from "../../admin/common/DateRangeFilter";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { longDate } from "../customers/customerMeta";
import { COMMISSION_STATUS } from "../dashboard/salesMeta";
import { CommissionDrawer } from "./CommissionDrawer";
import { PageViewTabs } from "../PageViewTabs";
import { CommissionFlow, type FlowStep } from "./CommissionFlow";

const th =
  "whitespace-nowrap px-4 py-3 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground first:pl-5 last:pr-5";
const td = "px-4 py-3 align-middle first:pl-5 last:pr-5";

const EMPTY: Pick<CommissionsQuery, "q" | "status" | "stage" | "date"> = {
  q: "",
  status: "all",
  stage: "all",
  date: { preset: "all" },
};

/** Flow step → table filter. */
const STEP_FILTER: Record<FlowStep, Pick<CommissionsQuery, "status" | "stage">> = {
  sale: { status: "all", stage: "all" },
  refund_window: { status: "pending", stage: "refund_window" },
  validation: { status: "pending", stage: "validation" },
  available: { status: "available", stage: "all" },
  paid: { status: "paid", stage: "all" },
  rejected: { status: "rejected", stage: "all" },
  reversed: { status: "reversed", stage: "all" },
};

export function CommissionsPage({
  state,
  selectedId,
  onChange,
  onSelect,
}: {
  state: CommissionsQuery;
  selectedId: string | null;
  onChange: (patch: Partial<CommissionsQuery>) => void;
  onSelect: (id: string | null) => void;
}) {
  const q = useSalesCommissions(state);
  const d = q.data;
  const k = d?.kpis;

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
    state.q !== "" ||
    state.status !== "all" ||
    state.stage !== "all" ||
    state.date.preset !== "all";
  const reset = () => {
    setText("");
    onChange(EMPTY);
  };
  const active: FlowStep | null =
    state.stage !== "all"
      ? state.stage
      : state.status === "all" || state.status === "pending"
        ? null
        : state.status;
  const pageCount = Math.max(1, Math.ceil((d?.total ?? 0) / state.pageSize));

  return (
    <PageContainer>
      <PageHeader title="Commissions" description="Track your sales commissions and earnings." />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load your commissions"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <div className="space-y-6" aria-busy={q.fetching}>
          <section
            aria-label="Commission summary"
            className="grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 xl:grid-cols-4"
          >
            <AdminKpiCard
              label="Total Earned"
              value={formatCurrency(k?.earned ?? 0)}
              hint={`${d?.rangeLabel ?? ""} · excl. rejected & reversed`}
              icon={<Coins />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Pending"
              value={formatCurrency(k?.pending ?? 0)}
              hint={`${k?.pendingCount ?? 0} sales in the 7-day pending period`}
              icon={<Clock />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Available"
              value={formatCurrency(k?.available ?? 0)}
              hint={`${k?.availableCount ?? 0} commissions in your wallet · balance ${formatCurrency(k?.walletBalance ?? 0)}`}
              icon={<WalletCards />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Paid"
              value={formatCurrency(k?.paid ?? 0)}
              hint={`${formatNumber(k?.paidCount ?? 0)} commissions paid out to you`}
              icon={<Wallet />}
              loading={q.loading}
              error={q.error}
            />
          </section>

          {d ? (
            <CommissionFlow
              flow={d.flow}
              walletBalance={d.kpis.walletBalance}
              active={active}
              onStep={(step) => onChange(STEP_FILTER[step])}
            />
          ) : (
            <Skeleton className="h-44 rounded-xl" />
          )}

          <PageViewTabs
            label="Commission status"
            value={state.status}
            onChange={(status) => onChange({ status, stage: "all" })}
            tabs={[
              { value: "all", label: "All", count: d?.flow.sales.count },
              {
                value: "pending",
                label: "Pending",
                count: d ? d.flow.refundWindow.count + d.flow.validation.count : undefined,
              },
              { value: "available", label: "Available", count: d?.flow.available.count },
              { value: "paid", label: "Paid", count: d?.flow.paid.count },
              { value: "rejected", label: "Rejected", count: d?.flow.rejected.count },
              { value: "reversed", label: "Reversed", count: d?.flow.reversed.count },
            ]}
          />
          <section
            aria-labelledby="commissions-title"
            className="rounded-xl border border-border bg-card"
          >
            <div className="space-y-3 border-b border-border px-5 py-4">
              <div>
                <h2 id="commissions-title" className="text-sm font-semibold">
                  All commissions
                </h2>
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {d
                    ? `${formatNumber(d.total)} commission${d.total === 1 ? "" : "s"}${filtered ? ` ${d.total === 1 ? "matches" : "match"} your filters` : ""}${state.stage === "validation" ? " · in validation" : state.stage === "refund_window" ? " · in the refund window" : ""} · newest first`
                    : "Loading commissions…"}
                </p>
              </div>
              <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
                <div className="relative w-full lg:max-w-72">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    aria-label="Search commissions"
                    placeholder="Commission, order, customer or course"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    className="h-9 pl-9"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                  <DateRangeFilter
                    value={state.date}
                    onChange={(date) => onChange({ date })}
                    className="sm:w-44"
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
            ) : !d || d.rows.length === 0 ? (
              <div className="py-8">
                <EmptyState
                  icon={<SearchX className="size-5 text-muted-foreground" />}
                  title={filtered ? "No commissions match" : "No commissions yet"}
                  description={
                    filtered
                      ? "Try a different search, status or date range."
                      : "Every sale you record earns a commission here."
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
                        <th className={th}>Commission ID</th>
                        <th className={th}>Order</th>
                        <th className={th}>Customer</th>
                        <th className={th}>Course</th>
                        <th className={cn(th, "text-right")}>Order Amount</th>
                        <th className={cn(th, "text-right")}>Rate</th>
                        <th className={cn(th, "text-right")}>Commission</th>
                        <th className={th}>Status</th>
                        <th className={th}>Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {d.rows.map((r) => {
                        const st = COMMISSION_STATUS[r.status];
                        const lost = r.status === "rejected" || r.status === "reversed";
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
                                aria-label={`Open commission ${r.id}`}
                                className="whitespace-nowrap rounded-sm font-mono text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/30"
                              >
                                {r.id}
                              </button>
                            </td>
                            <td className={td}>
                              <Link
                                to="/sales-agent/orders"
                                search={{ order: r.orderId, date: "all" }}
                                className="whitespace-nowrap rounded-sm font-mono text-xs text-muted-foreground outline-none hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring/30"
                              >
                                {r.orderId}
                              </Link>
                            </td>
                            <td className={td}>
                              <Link
                                to="/sales-agent/customers/$id"
                                params={{ id: r.customerId }}
                                className="block whitespace-nowrap rounded-sm font-medium outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/30"
                              >
                                {r.customer}
                              </Link>
                            </td>
                            <td className={cn(td, "max-w-[220px]")}>
                              <span className="line-clamp-1 text-muted-foreground">{r.course}</span>
                            </td>
                            <td className={cn(td, "tabular whitespace-nowrap text-right")}>
                              {formatCurrency(r.orderAmount)}
                            </td>
                            <td className={cn(td, "tabular text-right text-muted-foreground")}>
                              {r.rate}%
                            </td>
                            <td
                              className={cn(
                                td,
                                "tabular whitespace-nowrap text-right font-medium",
                                lost ? "text-muted-foreground line-through" : "text-success",
                              )}
                            >
                              {formatCurrency(r.commission)}
                            </td>
                            <td className={td}>
                              <ToneBadge tone={st.tone} label={st.label} />
                              {r.stage === "validation" || r.stage === "refund_window" ? (
                                <span className="mt-0.5 block whitespace-nowrap text-[11px] text-muted-foreground">
                                  {r.stage === "validation" ? "In validation" : "Refund window"}
                                </span>
                              ) : r.status === "available" ? (
                                <span className="mt-0.5 block whitespace-nowrap text-[11px] text-muted-foreground">
                                  In your wallet
                                </span>
                              ) : null}
                            </td>
                            <td
                              className={cn(td, "whitespace-nowrap text-xs text-muted-foreground")}
                            >
                              {longDate(r.date)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="border-t border-border px-5 py-3">
                  <AdminPagination
                    label="Commissions pagination"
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

      <CommissionDrawer id={selectedId} onClose={() => onSelect(null)} />
    </PageContainer>
  );
}
