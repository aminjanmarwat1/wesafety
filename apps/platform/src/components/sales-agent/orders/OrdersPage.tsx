import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  BookOpen,
  CircleCheck,
  Clock,
  Coins,
  Eye,
  MoreHorizontal,
  Plus,
  ReceiptText,
  Search,
  SearchX,
  TrendingUp,
  Undo2,
  UserRound,
  Wallet,
  X,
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
import { useCan } from "@/hooks/useCan";
import { useSalesMutations, useSalesOrders } from "@/hooks/useSalesAgentPortal";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { type OrderRow, type OrdersQuery } from "@/api/sales";
import { useCourseOptions } from "../useSalesPreferences";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { AdminPagination } from "../../admin/common/AdminPagination";
import { DateRangeFilter } from "../../admin/common/DateRangeFilter";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { PageViewTabs } from "../PageViewTabs";
import { PAYMENT } from "../customers/customerMeta";
import { COMMISSION_STATUS, when } from "../dashboard/salesMeta";
import { CreateOrderDrawer } from "./CreateOrderDrawer";
import { OrderDrawer } from "./OrderDrawer";
import { METHOD_LABEL } from "./orderMeta";

const th =
  "whitespace-nowrap px-4 py-3 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground first:pl-5 last:pr-5";
const td = "px-4 py-3 align-middle first:pl-5 last:pr-5";

const EMPTY_FILTERS: Pick<OrdersQuery, "q" | "course" | "payment" | "date"> = {
  q: "",
  course: "all",
  payment: "all",
  date: { preset: "30d" },
};

function FilterSelect({
  label,
  value,
  all,
  options,
  onChange,
  className,
}: {
  label: string;
  value: string;
  all: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        className={cn(
          "h-9 text-xs",
          value !== "all" && "border-primary/40 bg-primary-soft/40",
          className,
        )}
        aria-label={label}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{all}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function OrdersPage({
  state,
  selectedId,
  onChange,
  onSelect,
}: {
  state: OrdersQuery;
  selectedId: string | null;
  onChange: (patch: Partial<OrdersQuery>) => void;
  onSelect: (id: string | null) => void;
}) {
  const courseOptions = useCourseOptions(false);
  const navigate = useNavigate();
  const q = useSalesOrders(state);
  const d = q.data;
  const k = d?.kpis;
  const { markPaid } = useSalesMutations();
  const [creating, setCreating] = useState(false);
  // Stage 1.3.4: buttons follow the role's permissions (the API enforces them).
  const can = useCan();
  const [toCommission, setToCommission] = useState(false);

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
    state.course !== "all" ||
    state.payment !== "all" ||
    state.date.preset !== "30d";
  const reset = () => {
    setText("");
    onChange(EMPTY_FILTERS);
  };
  const pageCount = Math.max(1, Math.ceil((d?.total ?? 0) / state.pageSize));
  const range = d?.rangeLabel ?? "";
  const share = (n: number) => (k?.total ? `${((n / k.total) * 100).toFixed(0)}% of orders` : "—");

  async function pay(o: OrderRow) {
    try {
      await markPaid(o.id);
      toast.success("Payment recorded.", {
        description: `${o.id} · ${formatCurrency(o.amount - o.paid)} · awaiting verification by TST`,
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't record the payment.");
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title="Orders"
        description="Track orders generated through your sales activity."
        actions={
          can("orders.create") ? (
            <Button className="h-9" onClick={() => setCreating(true)}>
              <Plus className="size-4" />
              Create Order
            </Button>
          ) : undefined
        }
      />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load your orders"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <div className="space-y-6" aria-busy={q.fetching}>
          <section
            aria-label="Order summary"
            className="grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-5"
          >
            <AdminKpiCard
              label="Total Orders"
              value={formatNumber(k?.total ?? 0)}
              hint={range}
              icon={<ReceiptText />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Paid"
              value={formatNumber(k?.paid ?? 0)}
              hint={`Paid in full · ${share(k?.paid ?? 0)}`}
              icon={<CircleCheck />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Pending"
              value={formatNumber(k?.pending ?? 0)}
              hint={`${k?.partial ?? 0} on instalments · ${formatCurrency((k?.revenue ?? 0) - (k?.collected ?? 0))} due`}
              icon={<Clock />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Refunded"
              value={formatNumber(k?.refunded ?? 0)}
              hint="Not counted in revenue"
              icon={<Undo2 />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Revenue"
              value={formatCurrency(k?.revenue ?? 0)}
              hint={`${formatCurrency(k?.collected ?? 0)} collected`}
              icon={<TrendingUp />}
              loading={q.loading}
              error={q.error}
            />
          </section>

          <PageViewTabs
            label="Payment status"
            value={state.payment}
            onChange={(payment) => onChange({ payment })}
            tabs={[
              { value: "all", label: "All", count: k?.total },
              { value: "paid", label: "Paid", count: k?.paid },
              { value: "partial", label: "Instalments", count: k?.partial },
              {
                value: "pending",
                label: "Awaiting payment",
                count: k ? k.pending - k.partial : undefined,
              },
              { value: "refunded", label: "Refunded", count: k?.refunded },
            ]}
          />
          <section
            aria-labelledby="orders-title"
            className="rounded-xl border border-border bg-card"
          >
            <div className="space-y-3 border-b border-border px-5 py-4">
              <div>
                <h2 id="orders-title" className="text-sm font-semibold">
                  Order history
                </h2>
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {d
                    ? `${formatNumber(d.total)} order${d.total === 1 ? "" : "s"}${filtered ? ` ${d.total === 1 ? "matches" : "match"} your filters` : ""} · ${range.toLowerCase()} · newest first`
                    : "Loading orders…"}
                </p>
              </div>
              <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
                <div className="relative w-full lg:max-w-72">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    aria-label="Search orders"
                    placeholder="Order ID, customer, customer ID or course"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    className="h-9 pl-9"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                  <FilterSelect
                    label="Course"
                    value={state.course}
                    all="All courses"
                    options={courseOptions}
                    onChange={(course) => onChange({ course })}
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
                {Array.from({ length: 8 }, (_, i) => (
                  <Skeleton key={i} className="h-11 w-full" />
                ))}
              </div>
            ) : !d || d.rows.length === 0 ? (
              <div className="py-8">
                <EmptyState
                  icon={<SearchX className="size-5 text-muted-foreground" />}
                  title={filtered ? "No orders match" : "No orders yet"}
                  description={
                    filtered
                      ? "Try a different search, course, payment status or date range."
                      : "Orders you create will appear here."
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
                        <th className={th}>Order ID</th>
                        <th className={th}>Customer</th>
                        <th className={th}>Course</th>
                        <th className={cn(th, "text-right")}>Amount</th>
                        <th className={th}>Payment Status</th>
                        <th className={cn(th, "text-right")}>Commission</th>
                        <th className={th}>Date</th>
                        <th className={cn(th, "text-right")}>
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {d.rows.map((o) => {
                        const p = PAYMENT[o.payment];
                        const c = COMMISSION_STATUS[o.status];
                        const refunded = o.payment === "refunded";
                        const due = o.payment === "pending" || o.payment === "partial";
                        return (
                          <tr
                            key={o.id}
                            className={cn(
                              "cursor-pointer transition-colors hover:bg-surface",
                              selectedId === o.id && "bg-primary-soft/40",
                            )}
                            onClick={(e) => {
                              const t = e.target as HTMLElement;
                              if (!e.currentTarget.contains(t) || t.closest("button, a")) return;
                              onSelect(o.id);
                            }}
                          >
                            <td className={td}>
                              <button
                                type="button"
                                onClick={() => onSelect(o.id)}
                                aria-label={`Open order ${o.id}`}
                                className="whitespace-nowrap rounded-sm font-mono text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/30"
                              >
                                {o.id}
                              </button>
                            </td>
                            <td className={td}>
                              <Link
                                to="/sales-agent/customers/$id"
                                params={{ id: o.customerId }}
                                className="block whitespace-nowrap rounded-sm font-medium outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/30"
                              >
                                {o.customer}
                              </Link>
                              <span className="block font-mono text-[11px] text-muted-foreground">
                                {o.customerId}
                              </span>
                            </td>
                            <td className={cn(td, "max-w-[240px]")}>
                              <span className="line-clamp-1 text-muted-foreground">{o.course}</span>
                            </td>
                            <td className={cn(td, "whitespace-nowrap text-right")}>
                              <span
                                className={cn(
                                  "tabular font-medium",
                                  refunded && "text-muted-foreground line-through",
                                )}
                              >
                                {formatCurrency(o.amount)}
                              </span>
                              {o.discount ? (
                                <span className="tabular block text-[11px] text-muted-foreground">
                                  {formatCurrency(o.discount)} off
                                </span>
                              ) : null}
                            </td>
                            <td className={td}>
                              <ToneBadge tone={p.tone} label={p.label} />
                              <span className="mt-0.5 block whitespace-nowrap text-[11px] text-muted-foreground">
                                {o.payment === "partial"
                                  ? `${formatCurrency(o.paid)} of ${formatCurrency(o.amount)}`
                                  : METHOD_LABEL[o.method]}
                              </span>
                            </td>
                            <td className={cn(td, "whitespace-nowrap text-right")}>
                              <span
                                className={cn(
                                  "tabular font-medium",
                                  refunded ? "text-destructive line-through" : "text-success",
                                )}
                              >
                                {formatCurrency(o.commission)}
                              </span>
                              <span className="block text-[11px] text-muted-foreground">
                                {c.label}
                              </span>
                            </td>
                            <td
                              className={cn(td, "whitespace-nowrap text-xs text-muted-foreground")}
                            >
                              {when(o.date)}
                            </td>
                            <td className={cn(td, "text-right")}>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="size-8 text-muted-foreground"
                                    aria-label={`Actions for ${o.id}`}
                                  >
                                    <MoreHorizontal className="size-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-48">
                                  <DropdownMenuItem onSelect={() => onSelect(o.id)}>
                                    <Eye className="size-4" />
                                    View details
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onSelect={() =>
                                      void navigate({
                                        to: "/sales-agent/customers/$id",
                                        params: { id: o.customerId },
                                      })
                                    }
                                  >
                                    <UserRound className="size-4" />
                                    View customer
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onSelect={() =>
                                      void navigate({
                                        to: "/sales-agent/customers/$id",
                                        params: { id: o.customerId },
                                        search: { tab: "courses" },
                                      })
                                    }
                                  >
                                    <BookOpen className="size-4" />
                                    View course
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onSelect={() => {
                                      setToCommission(true);
                                      onSelect(o.id);
                                    }}
                                  >
                                    <Coins className="size-4" />
                                    View commission
                                  </DropdownMenuItem>
                                  {due && can("orders.create") ? (
                                    <>
                                      <DropdownMenuSeparator />
                                      <DropdownMenuItem onSelect={() => void pay(o)}>
                                        <Wallet className="size-4" />
                                        Mark as paid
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
                <div className="border-t border-border px-5 py-3">
                  <AdminPagination
                    label="Orders pagination"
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

      <CreateOrderDrawer
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(id) => onSelect(id)}
      />
      <OrderDrawer
        id={selectedId}
        focusCommission={toCommission}
        onClose={() => {
          setToCommission(false);
          onSelect(null);
        }}
      />
    </PageContainer>
  );
}
