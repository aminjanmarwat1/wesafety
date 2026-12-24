import { useState } from "react";
import {
  Banknote,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  Info,
  MoreHorizontal,
  Receipt,
  RotateCcw,
  Sigma,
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
import type { ApiPayout, PayoutMethod } from "@/api/payouts";
import { useMyPayouts, usePayoutMutations } from "@/hooks/usePayouts";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { AdminPagination } from "../../admin/common/AdminPagination";
import { ConfirmDialog } from "../../admin/common/ConfirmDialog";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { whenLabel } from "../dashboard/affiliateMeta";
import { PayoutDrawer } from "./PayoutDrawer";
import {
  PAYOUT_METHODS,
  PAYOUT_PAGE_SIZES,
  PAYOUT_STATUS,
  PAYOUT_TABS,
  type PayoutsQuery,
} from "./payoutMeta";
import { RequestPayoutDrawer } from "./RequestPayoutDrawer";

const th =
  "whitespace-nowrap px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground";
const thNum = cn(th, "text-right");
const td = "px-3 py-3 align-middle";
const tdNum = cn(td, "tabular text-right");

const money = (n: number) =>
  formatCurrency(n, { decimals: Math.round(Math.abs(n) * 100) % 100 !== 0 });

function RowActions({
  row,
  onView,
  onCancel,
}: {
  row: ApiPayout;
  onView: () => void;
  onCancel: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${row.id}`}>
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem onSelect={onView}>
          <Eye className="size-4" />
          View details
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() =>
            void navigator.clipboard
              .writeText(row.id)
              .then(() => toast.success("Payout ID copied."))
              .catch(() => toast.error("Couldn't copy the payout ID."))
          }
        >
          <Copy className="size-4" />
          Copy payout ID
        </DropdownMenuItem>
        {row.status === "pending" ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={onCancel}
              className="text-destructive focus:text-destructive"
            >
              <XCircle className="size-4" />
              Cancel request
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function PayoutsPage({
  state,
  selectedId,
  onChange,
  onSelect,
}: {
  state: PayoutsQuery;
  selectedId: string | null;
  onChange: (patch: Partial<PayoutsQuery>) => void;
  onSelect: (id: string | null) => void;
}) {
  const q = useMyPayouts({
    status: state.status === "all" ? undefined : state.status,
    method: state.method === "all" ? undefined : state.method,
    date_from: state.from || undefined,
    date_to: state.to || undefined,
    amount_min: state.min.replace(/\.$/, "") || undefined,
    amount_max: state.max.replace(/\.$/, "") || undefined,
    page: state.page,
    per_page: state.pageSize,
  });
  const d = q.data;
  const k = d?.summary;
  const e = d?.eligibility;
  const { cancelOwn } = usePayoutMutations();
  const [requestOpen, setRequestOpen] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const filtered =
    state.method !== "all" ||
    state.from !== "" ||
    state.to !== "" ||
    state.min !== "" ||
    state.max !== "";

  return (
    <PageContainer>
      <PageHeader
        title="Payouts"
        description="Request payouts from your available balance and follow them until they're paid."
        actions={
          <Button className="h-9" onClick={() => setRequestOpen(true)} disabled={!e?.eligible}>
            <Banknote className="size-4" />
            Request Payout
          </Button>
        }
      />

      {q.error && !d ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load your payouts"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5" aria-busy={q.fetching}>
          <section
            aria-label="Payout summary"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
          >
            <AdminKpiCard
              label="Available"
              value={money(k?.available ?? 0)}
              hint={e && !e.eligible && e.reasons[0] ? e.reasons[0] : "Ready to request"}
              icon={<Wallet className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Pending Payouts"
              value={money(k?.pending ?? 0)}
              hint={
                k?.pendingCount
                  ? `${formatNumber(k.pendingCount)} request${k.pendingCount === 1 ? "" : "s"} in progress`
                  : "No requests in progress"
              }
              icon={<Clock className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Total Paid"
              value={money(k?.paid ?? 0)}
              hint={
                k?.paidCount
                  ? `${formatNumber(k.paidCount)} payout${k.paidCount === 1 ? "" : "s"} paid`
                  : "No payouts yet"
              }
              icon={<CheckCircle2 className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Total Requested"
              value={money(k?.requested ?? 0)}
              hint="Excludes rejected and cancelled requests"
              icon={<Sigma className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
          </section>

          <section
            aria-label="How payouts work"
            className="flex flex-col gap-3 rounded-xl border border-border bg-surface/50 px-5 py-4 text-sm sm:flex-row sm:items-center"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
              <Info className="size-4" />
            </span>
            <p className="min-w-0 flex-1 text-muted-foreground">
              Request a payout of{" "}
              <span className="font-medium text-foreground">{money(e?.minimum ?? 0)}</span> or more
              from your available balance. The amount is reserved straight away, reviewed by the TST
              finance team and sent to your saved account. Rejected, cancelled or failed requests go
              back to your available balance.
            </p>
          </section>

          <section
            aria-labelledby="payouts-title"
            className="rounded-xl border border-border bg-card shadow-card"
          >
            <div className="border-b border-border px-5 py-4">
              <h2 id="payouts-title" className="text-sm font-semibold">
                Payout history
              </h2>
              <p className="text-xs text-muted-foreground">
                Your payout requests. Click one to see its timeline.
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Payout status"
              className="flex gap-1 overflow-x-auto border-b border-border px-3 scrollbar-slim"
            >
              {PAYOUT_TABS.map((t) => {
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
                      {formatNumber(d?.counts[t.value] ?? 0)}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2 border-b border-border px-5 py-3 sm:grid-cols-3 lg:grid-cols-6">
              <Select
                value={state.method}
                onValueChange={(v) => v && onChange({ method: v as PayoutMethod | "all" })}
              >
                <SelectTrigger className="h-9 text-xs" aria-label="Payment method">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All methods</SelectItem>
                  {PAYOUT_METHODS.map((m) => (
                    <SelectItem key={m.key} value={m.key}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                type="date"
                aria-label="Requested from"
                className="h-9 text-xs"
                value={state.from}
                max={state.to || undefined}
                onChange={(ev) => onChange({ from: ev.target.value })}
              />
              <Input
                type="date"
                aria-label="Requested to"
                className="h-9 text-xs"
                value={state.to}
                min={state.from || undefined}
                onChange={(ev) => onChange({ to: ev.target.value })}
              />
              <Input
                inputMode="decimal"
                aria-label="Minimum amount"
                placeholder="Min PKR"
                className="h-9 text-xs"
                value={state.min}
                onChange={(ev) => onChange({ min: ev.target.value.replace(/[^\d.]/g, "") })}
              />
              <Input
                inputMode="decimal"
                aria-label="Maximum amount"
                placeholder="Max PKR"
                className="h-9 text-xs"
                value={state.max}
                onChange={(ev) => onChange({ max: ev.target.value.replace(/[^\d.]/g, "") })}
              />
              {filtered ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-9 text-muted-foreground"
                  onClick={() => onChange({ method: "all", from: "", to: "", min: "", max: "" })}
                >
                  <RotateCcw className="size-3.5" />
                  Reset
                </Button>
              ) : null}
            </div>

            {q.loading ? (
              <div className="space-y-3 p-5" aria-busy="true">
                {Array.from({ length: 4 }, (_, i) => (
                  <Skeleton key={i} className="h-11 w-full" />
                ))}
              </div>
            ) : !d || d.items.length === 0 ? (
              <div className="py-8">
                <EmptyState
                  icon={<Receipt className="size-5 text-muted-foreground" />}
                  title={
                    filtered
                      ? "No payouts match your filters"
                      : state.status === "all"
                        ? "No payouts yet"
                        : `No ${PAYOUT_STATUS[state.status].label.toLowerCase()} payouts`
                  }
                  description={
                    filtered || state.status !== "all"
                      ? "Try another status or filter."
                      : "Request your first payout once you have an available balance."
                  }
                  action={
                    state.status === "all" && !filtered ? undefined : (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          onChange({
                            status: "all",
                            method: "all",
                            from: "",
                            to: "",
                            min: "",
                            max: "",
                          })
                        }
                      >
                        Show all payouts
                      </Button>
                    )
                  }
                />
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[860px] text-sm">
                    <thead className="bg-surface/60">
                      <tr>
                        <th className={th}>Payout ID</th>
                        <th className={thNum}>Amount</th>
                        <th className={th}>Payment Method</th>
                        <th className={th}>Requested</th>
                        <th className={th}>Updated</th>
                        <th className={th}>Status</th>
                        <th className={cn(th, "relative w-12")}>
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {d.items.map((p) => {
                        const s = PAYOUT_STATUS[p.status];
                        const closed =
                          p.status === "rejected" ||
                          p.status === "cancelled" ||
                          p.status === "failed";
                        return (
                          <tr
                            key={p.id}
                            className={cn(
                              "cursor-pointer transition-colors hover:bg-surface/50",
                              selectedId === p.id && "bg-primary-soft/40",
                            )}
                            onClick={(ev) => {
                              const target = ev.target as HTMLElement;
                              if (!ev.currentTarget.contains(target) || target.closest("button"))
                                return;
                              onSelect(p.id);
                            }}
                          >
                            <td className={td}>
                              <button
                                type="button"
                                onClick={() => onSelect(p.id)}
                                aria-label={`Open payout ${p.id}`}
                                className="rounded-sm font-mono text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                {p.id}
                              </button>
                              <span className="block text-[11px] text-muted-foreground">
                                {p.source === "staff" ? "Created by TST" : "Your request"}
                              </span>
                            </td>
                            <td
                              className={cn(
                                tdNum,
                                "whitespace-nowrap font-semibold",
                                closed && "text-muted-foreground line-through",
                              )}
                            >
                              {money(p.amount)}
                            </td>
                            <td className={cn(td, "whitespace-nowrap")}>
                              <span className="block font-medium">{p.methodLabel}</span>
                              <span className="block font-mono text-[11px] text-muted-foreground">
                                {p.account}
                              </span>
                            </td>
                            <td className={cn(td, "whitespace-nowrap text-xs")}>
                              {p.requestedAt ? whenLabel(p.requestedAt) : "—"}
                            </td>
                            <td className={cn(td, "whitespace-nowrap text-xs")}>
                              {p.updatedAt ? whenLabel(p.updatedAt) : "—"}
                            </td>
                            <td className={td}>
                              <ToneBadge tone={s.tone} label={s.label} />
                            </td>
                            <td className={cn(td, "text-right")}>
                              <RowActions
                                row={p}
                                onView={() => onSelect(p.id)}
                                onCancel={() => setCancelling(p.id)}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="border-t border-border px-5 py-3">
                  <AdminPagination
                    label="Payouts pagination"
                    page={d.pagination.page}
                    pageCount={d.pagination.totalPages}
                    pageSize={state.pageSize}
                    pageSizes={PAYOUT_PAGE_SIZES}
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

      <PayoutDrawer id={selectedId} onClose={() => onSelect(null)} onCancel={setCancelling} />
      <RequestPayoutDrawer open={requestOpen} onOpenChange={setRequestOpen} />
      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(open) => !open && setCancelling(null)}
        title="Cancel this payout request?"
        description={`${cancelling ?? ""} will be withdrawn and the amount goes back to your available balance. You can request again at any time.`}
        confirmLabel="Cancel request"
        destructive
        onConfirm={async () => {
          if (!cancelling) return;
          try {
            await cancelOwn(cancelling);
            toast.success("Payout request cancelled.", {
              description: "The amount is back in your available balance.",
            });
          } catch (error) {
            toast.error(errorMessage(error, "Couldn't cancel the request."));
          }
        }}
      />
    </PageContainer>
  );
}
