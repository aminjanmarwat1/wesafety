import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  BookOpen,
  CircleCheck,
  Clock,
  Eye,
  ListChecks,
  MoreHorizontal,
  ReceiptText,
  RotateCcw,
  Search,
  SearchX,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useStudentOrders } from "@/hooks/useStudentPortal";
import { dateRangeBounds } from "@/lib/dateRange";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { OrderStatus, StudentOrder } from "@/api/learner";

const ORDER_STATUSES: readonly OrderStatus[] = ["paid", "pending", "refunded", "cancelled"];
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { DateRangeFilter } from "../../admin/common/DateRangeFilter";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { PageViewTabs } from "../../sales-agent/PageViewTabs";
import { CourseCover } from "../dashboard/CourseCover";
import { FilterSelect } from "../FilterSelect";
import { dayDate, EMPTY_ORDER_FILTERS, ORDER_STATUS, type OrdersState } from "../studentMeta";
import { StudentOrderDrawer } from "./StudentOrderDrawer";

const th =
  "whitespace-nowrap px-4 py-3 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground first:pl-5 last:pr-5";
const td = "px-4 py-3 align-middle first:pl-5 last:pr-5";

function RowActions({ o, onView }: { o: StudentOrder; onView: () => void }) {
  const hasCourse =
    o.courseId && (o.enrollmentStatus === "active" || o.enrollmentStatus === "completed");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label={`Actions for ${o.id}`}
          onClick={(ev) => ev.stopPropagation()}
        >
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48" onClick={(ev) => ev.stopPropagation()}>
        <DropdownMenuItem onSelect={onView}>
          <Eye className="size-4" />
          View details
        </DropdownMenuItem>
        {hasCourse && o.courseId ? (
          <DropdownMenuItem asChild>
            <Link to="/student/courses/$courseId" params={{ courseId: o.courseId }}>
              <BookOpen className="size-4" />
              View Course
            </Link>
          </DropdownMenuItem>
        ) : null}
        {o.enrollmentId ? (
          <DropdownMenuItem asChild>
            <Link to="/student/enrollments" search={{ enrollment: o.enrollmentId }}>
              <ListChecks className="size-4" />
              View Enrollment
            </Link>
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function matches(o: StudentOrder, q: string) {
  if (!q) return true;
  const n = q.toLowerCase();
  return [o.id, o.course, o.code, o.enrollmentId ?? "", o.transaction.id ?? "", o.method].some(
    (f) => f.toLowerCase().includes(n),
  );
}

export function StudentOrdersPage({
  state,
  selectedId,
  onChange,
  onSelect,
}: {
  state: OrdersState;
  selectedId: string | null;
  onChange: (patch: Partial<OrdersState>) => void;
  onSelect: (id: string | null) => void;
}) {
  const q = useStudentOrders();
  const all = q.data;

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

  const courses = useMemo(() => [...new Set((all ?? []).map((o) => o.course))].sort(), [all]);
  const course = all && !courses.includes(state.course) ? "all" : state.course;

  const rows = useMemo(() => {
    const bounds = dateRangeBounds(state.date);
    return (all ?? []).filter((o) => {
      const t = new Date(o.placedAt).getTime();
      return (
        matches(o, text.trim()) &&
        (state.status === "all" || o.status === state.status) &&
        (course === "all" || o.course === course) &&
        (!bounds || (t >= bounds[0] && t < bounds[1]))
      );
    });
  }, [all, text, state.status, state.date, course]);

  const of = (s: StudentOrder["status"]) => (all ?? []).filter((o) => o.status === s);
  const paid = of("paid");
  const refunded = of("refunded");
  const pending = of("pending");
  const sum = (list: StudentOrder[]) => list.reduce((a, o) => a + o.total, 0);

  const filtered =
    text.trim() !== "" || state.status !== "all" || course !== "all" || state.date.preset !== "all";
  const reset = () => {
    setText("");
    onChange(EMPTY_ORDER_FILTERS);
  };

  return (
    <PageContainer>
      <PageHeader title="My Orders" description="View your course purchases and order history." />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load your orders"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <div className="space-y-6">
          <section
            aria-label="Order summary"
            className="grid grid-cols-2 gap-x-6 gap-y-6 sm:gap-x-8 xl:grid-cols-4"
          >
            <AdminKpiCard
              label="Total Orders"
              value={formatNumber(all?.length ?? 0)}
              hint={`${of("cancelled").length} cancelled`}
              icon={<ReceiptText />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Paid"
              value={formatNumber(paid.length)}
              hint={`${formatCurrency(sum(paid))} spent`}
              icon={<CircleCheck />}
              loading={q.loading}
            />
            <AdminKpiCard
              label="Pending"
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
              label="Refunded"
              value={formatNumber(refunded.length)}
              hint={`${formatCurrency(sum(refunded))} returned`}
              icon={<RotateCcw />}
              loading={q.loading}
            />
          </section>

          <PageViewTabs
            label="Order status"
            value={state.status}
            onChange={(status) => onChange({ status })}
            className="-mb-2 max-w-full overflow-x-auto scrollbar-slim"
            tabs={[
              { value: "all", label: "All", count: all?.length },
              ...ORDER_STATUSES.map((s) => ({
                value: s,
                label: ORDER_STATUS[s].label,
                count: all ? of(s).length : undefined,
              })),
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
                  {all
                    ? `${formatNumber(rows.length)} order${rows.length === 1 ? "" : "s"}${
                        filtered ? ` ${rows.length === 1 ? "matches" : "match"} your filters` : ""
                      } · newest first`
                    : "Loading orders…"}
                </p>
              </div>
              <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
                <div className="relative w-full lg:max-w-72">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    aria-label="Search orders"
                    placeholder="Order ID, course or transaction"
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
                    options={ORDER_STATUSES.map((s) => ({
                      value: s,
                      label: ORDER_STATUS[s].label,
                    }))}
                    onChange={(v) => onChange({ status: v as OrdersState["status"] })}
                    className="sm:w-36"
                  />
                  <DateRangeFilter
                    value={state.date}
                    onChange={(date) => onChange({ date })}
                    className="sm:w-44"
                  />
                  <FilterSelect
                    label="Course"
                    value={course}
                    all="All courses"
                    options={courses.map((c) => ({ value: c, label: c }))}
                    onChange={(v) => onChange({ course: v })}
                    className="col-span-2 sm:col-span-1 sm:w-52"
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
                  title={filtered ? "No orders match" : "No orders yet"}
                  description={
                    filtered
                      ? "Try a different course, status or date range."
                      : "Courses you buy will appear here."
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
                <table className="w-full min-w-[820px] text-sm">
                  <thead className="border-b border-border bg-surface/60">
                    <tr>
                      <th className={th}>Order ID</th>
                      <th className={th}>Course</th>
                      <th className={cn(th, "text-right")}>Amount</th>
                      <th className={th}>Payment Status</th>
                      <th className={th}>Order Date</th>
                      <th className={cn(th, "text-right")}>
                        <span className="sr-only sm:not-sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {rows.map((o) => {
                      const st = ORDER_STATUS[o.status];
                      return (
                        <tr
                          key={o.id}
                          onClick={() => onSelect(o.id)}
                          className={cn(
                            "cursor-pointer transition-colors hover:bg-surface/70",
                            selectedId === o.id && "bg-primary-soft/40",
                          )}
                        >
                          <td className={td}>
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                onSelect(o.id);
                              }}
                              className="rounded font-mono text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/30"
                              aria-label={`View order ${o.id}`}
                            >
                              {o.id}
                            </button>
                          </td>
                          <td className={td}>
                            <div className="flex min-w-0 items-center gap-3">
                              <CourseCover
                                course={o}
                                size="xs"
                                className="size-9 shrink-0 rounded-lg"
                              />
                              <div className="min-w-0">
                                <p className="max-w-64 truncate font-medium" title={o.course}>
                                  {o.course}
                                </p>
                                <p className="text-xs text-muted-foreground">{o.method}</p>
                              </div>
                            </div>
                          </td>
                          <td className={cn(td, "whitespace-nowrap text-right")}>
                            <span
                              className={cn(
                                "tabular font-medium",
                                (o.status === "refunded" || o.status === "cancelled") &&
                                  "text-muted-foreground line-through decoration-muted-foreground/50",
                              )}
                            >
                              {formatCurrency(o.total)}
                            </span>
                            {o.discount ? (
                              <span className="block text-[11px] text-success">
                                −{formatCurrency(o.discount)} discount
                              </span>
                            ) : null}
                          </td>
                          <td className={td}>
                            <ToneBadge tone={st.tone} label={st.label} />
                          </td>
                          <td className={cn(td, "whitespace-nowrap")}>{dayDate(o.placedAt)}</td>
                          <td className={cn(td, "text-right")}>
                            <RowActions o={o} onView={() => onSelect(o.id)} />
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
      <StudentOrderDrawer id={selectedId} orders={all} onClose={() => onSelect(null)} />
    </PageContainer>
  );
}
