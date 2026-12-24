import { useEffect, useState } from "react";
import { CheckCircle2, Clock, Coins, Search, SearchX, Wallet, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useMyCommissions } from "@/hooks/useCommissions";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { AdminPagination } from "../../admin/common/AdminPagination";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { whenLabel } from "../dashboard/affiliateMeta";
import { CommissionDrawer } from "./CommissionDrawer";
import { COMMISSION_STATUS, COMMISSION_TABS, type CommissionTab } from "./commissionMeta";
import { StatusFlow } from "./StatusFlow";

export interface CommissionsQuery {
  status: CommissionTab;
  q: string;
  page: number;
  pageSize: number;
}

const th =
  "whitespace-nowrap px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground";
const thNum = cn(th, "text-right");
const td = "px-3 py-3 align-middle";
const tdNum = cn(td, "tabular text-right");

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
  const q = useMyCommissions({
    status: state.status === "all" ? undefined : state.status,
    search: state.q || undefined,
    page: state.page,
    per_page: state.pageSize,
  });
  const d = q.data;
  const k = d?.stats;
  const days = d?.validationDays ?? 14;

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

  const filtered = state.q !== "" || state.status !== "all";
  const counts: Record<CommissionTab, number> = {
    all: k?.all ?? 0,
    pending: k?.pending.count ?? 0,
    available: k?.available.count ?? 0,
    paid: k?.paid.count ?? 0,
    reversed: k?.reversed.count ?? 0,
  };

  return (
    <PageContainer>
      <PageHeader
        title="Commissions"
        description="Your real commissions — earned on every paid course order made through your links."
      />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load your commissions"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5" aria-busy={q.fetching}>
          <section
            aria-label="Commission summary"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
          >
            <AdminKpiCard
              label="Total Earned"
              value={formatCurrency(k?.total.amount ?? 0)}
              hint={`${formatNumber(k?.total.count ?? 0)} commissions · this month ${formatCurrency(k?.thisMonth ?? 0)}`}
              icon={<Coins className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Pending"
              value={formatCurrency(k?.pending.amount ?? 0)}
              hint={`${formatNumber(k?.pending.count ?? 0)} in validation`}
              icon={<Clock className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Available"
              value={formatCurrency(k?.available.amount ?? 0)}
              hint="Validated — part of your wallet balance"
              icon={<Wallet className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Paid"
              value={formatCurrency(k?.paid.amount ?? 0)}
              hint={k?.paid.count ? `${formatNumber(k.paid.count)} commissions` : "No payouts yet"}
              icon={<CheckCircle2 className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
          </section>

          {k ? <StatusFlow stats={k} days={days} /> : <Skeleton className="h-44 rounded-xl" />}

          <section
            aria-labelledby="commissions-title"
            className="rounded-xl border border-border bg-card shadow-card"
          >
            <div className="flex flex-col gap-3 border-b border-border px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 id="commissions-title" className="text-sm font-semibold">
                  Your commissions
                </h2>
                <p className="text-xs text-muted-foreground">
                  One per course sold through you. Rates depend on the course and your agreement —
                  click one to see how it was worked out.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative w-full sm:w-72">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    aria-label="Search commissions"
                    placeholder="Commission ID, order, course or learner"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    className="h-9 pl-9"
                  />
                </div>
                {filtered ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-9"
                    onClick={() => {
                      setText("");
                      onChange({ q: "", status: "all" });
                    }}
                  >
                    <X className="size-4" />
                    Reset
                  </Button>
                ) : null}
              </div>
            </div>

            <div
              role="tablist"
              aria-label="Commission status"
              className="flex gap-1 overflow-x-auto border-b border-border px-3 scrollbar-slim"
            >
              {COMMISSION_TABS.map((t) => {
                const active = state.status === t.value;
                return (
                  <button
                    key={t.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onChange({ status: t.value })}
                    className={cn(
                      "-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "border-primary text-foreground"
                        : "border-transparent text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t.label}
                    <span
                      className={cn(
                        "tabular rounded-full px-1.5 text-[11px]",
                        active ? "bg-primary-soft text-primary" : "bg-muted text-muted-foreground",
                      )}
                    >
                      {formatNumber(counts[t.value])}
                    </span>
                  </button>
                );
              })}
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
                  title={filtered ? "No commissions match" : "No commissions yet"}
                  description={
                    filtered
                      ? "Try a different search or status."
                      : "You earn a commission when someone you referred pays for a course."
                  }
                  action={
                    filtered ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setText("");
                          onChange({ q: "", status: "all" });
                        }}
                      >
                        Clear filters
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[980px] text-sm">
                    <thead className="bg-surface/60">
                      <tr>
                        <th className={th}>Commission ID</th>
                        <th className={th}>Order</th>
                        <th className={th}>Learner</th>
                        <th className={th}>Course</th>
                        <th className={thNum}>Amount Charged</th>
                        <th className={thNum}>Rate</th>
                        <th className={thNum}>Commission</th>
                        <th className={th}>Status</th>
                        <th className={thNum}>Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {d.items.map((c) => {
                        const s = COMMISSION_STATUS[c.status];
                        const struck = c.status === "cancelled" || c.status === "reversed";
                        return (
                          <tr
                            key={c.id}
                            className={cn(
                              "cursor-pointer transition-colors hover:bg-surface/50",
                              selectedId === c.id && "bg-primary-soft/40",
                            )}
                            onClick={(e) => {
                              const target = e.target as HTMLElement;
                              if (!e.currentTarget.contains(target) || target.closest("button"))
                                return;
                              onSelect(c.id);
                            }}
                          >
                            <td className={td}>
                              <button
                                type="button"
                                onClick={() => onSelect(c.id)}
                                aria-label={`Open commission ${c.id}`}
                                className="rounded-sm font-mono text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                {c.id}
                              </button>
                            </td>
                            <td className={cn(td, "whitespace-nowrap font-mono text-xs")}>
                              {c.order.id}
                            </td>
                            <td className={cn(td, "whitespace-nowrap font-medium")}>
                              {c.customer?.name ?? "—"}
                            </td>
                            <td className={cn(td, "max-w-[220px]")}>
                              <span className="line-clamp-2 text-muted-foreground">
                                {c.course?.title ?? "—"}
                              </span>
                            </td>
                            <td className={tdNum}>{formatCurrency(c.basis)}</td>
                            <td className={tdNum}>{c.rateSummary}</td>
                            <td
                              className={cn(
                                tdNum,
                                "font-semibold",
                                struck ? "text-muted-foreground line-through" : "text-success",
                              )}
                            >
                              {formatCurrency(struck ? c.amount : c.payable)}
                              {!struck && c.reversedAmount > 0 ? (
                                <span className="block text-[10px] font-normal text-muted-foreground">
                                  −{formatCurrency(c.reversedAmount)} refunded
                                </span>
                              ) : null}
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
                              {whenLabel(c.earnedAt)}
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
                    page={d.pagination.page}
                    pageCount={d.pagination.totalPages}
                    pageSize={state.pageSize}
                    pageSizes={[20, 50, 100]}
                    total={d.pagination.total}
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
