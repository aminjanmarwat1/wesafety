import { useEffect, useMemo, useState } from "react";
import { CircleCheck, Clock, RotateCcw, Search, SearchX, Wallet, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useStudentOrders, useStudentPayments } from "@/hooks/useStudentPortal";
import { dateRangeBounds } from "@/lib/dateRange";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { DateRangeFilter } from "../../admin/common/DateRangeFilter";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { PageViewTabs } from "../../sales-agent/PageViewTabs";
import { FilterSelect } from "../FilterSelect";
import {
  dateTime,
  EMPTY_PAYMENT_FILTERS,
  PAYMENT_METHODS,
  PAYMENT_RECORD_STATUS,
  PAYMENT_RECORD_STATUSES,
  type PaymentsState,
} from "../studentMeta";
import { toStudentPayment, type StudentPayment } from "./paymentMeta";
import { StudentPaymentDrawer } from "./StudentPaymentDrawer";

const th =
  "whitespace-nowrap px-4 py-3 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground first:pl-5 last:pr-5";
const td = "px-4 py-3 align-middle first:pl-5 last:pr-5";

function matches(p: StudentPayment, q: string) {
  if (!q) return true;
  const n = q.toLowerCase();
  return [p.id, p.orderId, p.course, p.method].some((f) => f.toLowerCase().includes(n));
}

export function StudentPaymentsPage({
  state,
  selectedId,
  onChange,
  onSelect,
}: {
  state: PaymentsState;
  selectedId: string | null;
  onChange: (patch: Partial<PaymentsState>) => void;
  onSelect: (id: string | null) => void;
}) {
  // Own payments and refunds (Transactions API, learner scope) + own orders for the course art.
  const q = useStudentPayments();
  const orders = useStudentOrders();
  const all = useMemo(() => {
    if (!q.data) return undefined;
    const byOrder = new Map((orders.data ?? []).map((o) => [o.id, o]));
    return q.data.items.map((t) => toStudentPayment(t, byOrder));
  }, [q.data, orders.data]);
  const truncated = (q.data?.total ?? 0) > (q.data?.items.length ?? 0);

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

  const method = PAYMENT_METHODS.includes(state.method as never) ? state.method : "all";
  const rows = useMemo(() => {
    const bounds = dateRangeBounds(state.date);
    return (all ?? []).filter((p) => {
      const t = new Date(p.at).getTime();
      return (
        matches(p, text.trim()) &&
        (state.status === "all" || p.status === state.status) &&
        (method === "all" || p.method === method) &&
        (!bounds || (t >= bounds[0] && t < bounds[1]))
      );
    });
  }, [all, text, state.status, state.date, method]);

  const of = (s: StudentPayment["status"]) => (all ?? []).filter((p) => p.status === s);
  const sum = (list: StudentPayment[]) => list.reduce((a, p) => a + p.amount, 0);
  const payments = (all ?? []).filter((p) => p.kind === "payment");
  // Successful payments (paid, partly or fully refunded since) and the refunds paid back.
  const succeeded = payments.filter((p) => p.status === "paid" || p.status === "refunded");
  const refunds = (all ?? []).filter((p) => p.kind === "refund");
  const pending = of("pending");
  const failed = of("failed");

  const filtered =
    text.trim() !== "" || state.status !== "all" || method !== "all" || state.date.preset !== "all";
  const reset = () => {
    setText("");
    onChange(EMPTY_PAYMENT_FILTERS);
  };

  return (
    <PageContainer>
      <PageHeader title="Payments" description="View your payment history." />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load your payments"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <div className="space-y-6">
          {truncated ? (
            <p role="note" className="rounded-lg border border-border bg-surface p-3 text-sm">
              Summary and filters cover only your latest {all?.length} payment and refund records.
              Older records are not searched.
            </p>
          ) : null}
          <section
            aria-label="Payment summary"
            className="grid grid-cols-2 gap-x-6 gap-y-6 sm:gap-x-8 xl:grid-cols-4"
          >
            <AdminKpiCard
              label={truncated ? "Spent in shown records" : "Total Spent"}
              value={formatCurrency(sum(succeeded) - sum(refunds))}
              hint="Paid, after refunds"
              icon={<Wallet />}
              loading={q.loading}
            />
            <AdminKpiCard
              label={truncated ? "Successful payments (shown)" : "Successful Payments"}
              value={formatNumber(succeeded.length)}
              hint={`${failed.length} failed attempt${failed.length === 1 ? "" : "s"}`}
              icon={<CircleCheck />}
              loading={q.loading}
            />
            <AdminKpiCard
              label={truncated ? "Pending (shown)" : "Pending"}
              value={formatNumber(pending.length)}
              hint={
                pending.length
                  ? `${formatCurrency(sum(pending))} being verified`
                  : "Nothing waiting"
              }
              icon={<Clock />}
              loading={q.loading}
            />
            <AdminKpiCard
              label={truncated ? "Refunds (shown)" : "Refunds"}
              value={formatNumber(refunds.length)}
              hint={`${formatCurrency(sum(refunds))} returned`}
              icon={<RotateCcw />}
              loading={q.loading}
            />
          </section>

          <PageViewTabs
            label="Payment status"
            value={state.status}
            onChange={(status) => onChange({ status })}
            className="-mb-2 max-w-full overflow-x-auto scrollbar-slim"
            tabs={[
              { value: "all", label: "All", count: all?.length },
              ...PAYMENT_RECORD_STATUSES.map((s) => ({
                value: s,
                label: PAYMENT_RECORD_STATUS[s].label,
                count: all ? of(s).length : undefined,
              })),
            ]}
          />

          <section
            aria-labelledby="payments-title"
            className="rounded-xl border border-border bg-card"
          >
            <div className="space-y-3 border-b border-border px-5 py-4">
              <div>
                <h2 id="payments-title" className="text-sm font-semibold">
                  Payment history
                </h2>
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {all
                    ? `${formatNumber(rows.length)} payment${rows.length === 1 ? "" : "s"}${
                        filtered ? ` ${rows.length === 1 ? "matches" : "match"} your filters` : ""
                      } · newest first${truncated ? ` · your latest ${all.length}` : ""}`
                    : "Loading payments…"}
                </p>
              </div>
              <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
                <div className="relative w-full lg:max-w-72">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    aria-label="Search payments"
                    placeholder="Transaction, order or course"
                    value={text}
                    onChange={(ev) => setText(ev.target.value)}
                    className="h-9 pl-9"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                  <FilterSelect
                    label="Status"
                    value={state.status}
                    all="All statuses"
                    options={PAYMENT_RECORD_STATUSES.map((s) => ({
                      value: s,
                      label: PAYMENT_RECORD_STATUS[s].label,
                    }))}
                    onChange={(v) => onChange({ status: v as PaymentsState["status"] })}
                    className="sm:w-36"
                  />
                  <FilterSelect
                    label="Payment method"
                    value={method}
                    all="All methods"
                    options={PAYMENT_METHODS.map((m) => ({ value: m, label: m }))}
                    onChange={(v) => onChange({ method: v })}
                    className="sm:w-48"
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
                {Array.from({ length: 6 }, (_, i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            ) : rows.length === 0 ? (
              <div className="py-8">
                <EmptyState
                  icon={<SearchX className="size-5 text-muted-foreground" />}
                  title={filtered ? "No payments match" : "No payments yet"}
                  description={
                    filtered
                      ? "Try a different status, method or date range."
                      : "Payments for your courses will appear here."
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
              <div className="relative overflow-x-auto">
                <table className="w-full min-w-[900px] text-sm">
                  <thead className="border-b border-border bg-surface/60">
                    <tr>
                      <th className={th}>Transaction ID</th>
                      <th className={th}>Order ID</th>
                      <th className={th}>Course</th>
                      <th className={cn(th, "text-right")}>Amount</th>
                      <th className={th}>Payment Method</th>
                      <th className={th}>Status</th>
                      <th className={th}>Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {rows.map((p) => {
                      const st = PAYMENT_RECORD_STATUS[p.status];
                      const muted = p.status === "failed";
                      return (
                        <tr
                          key={p.id}
                          onClick={() => onSelect(p.id)}
                          className={cn(
                            "cursor-pointer transition-colors hover:bg-surface/70",
                            selectedId === p.id && "bg-primary-soft/40",
                          )}
                        >
                          <td className={td}>
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                onSelect(p.id);
                              }}
                              className="rounded font-mono text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/30"
                              aria-label={`View payment ${p.id}`}
                            >
                              {p.id}
                            </button>
                          </td>
                          <td className={cn(td, "font-mono text-xs text-muted-foreground")}>
                            {p.orderId}
                          </td>
                          <td className={td}>
                            <p className="max-w-60 truncate font-medium" title={p.course}>
                              {p.course}
                            </p>
                          </td>
                          <td className={cn(td, "whitespace-nowrap text-right")}>
                            <span
                              className={cn(
                                "tabular font-medium",
                                muted &&
                                  "text-muted-foreground line-through decoration-muted-foreground/50",
                              )}
                            >
                              {p.kind === "refund" ? "+" : ""}
                              {formatCurrency(p.amount)}
                            </span>
                          </td>
                          <td className={cn(td, "whitespace-nowrap")}>
                            {p.kind === "refund" ? "Refund" : p.method}
                          </td>
                          <td className={td}>
                            <ToneBadge tone={st.tone} label={st.label} />
                          </td>
                          <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>
                            {dateTime(p.at)}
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
      <StudentPaymentDrawer id={selectedId} payments={all} onClose={() => onSelect(null)} />
    </PageContainer>
  );
}
