import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  BookOpen,
  CircleCheck,
  Clock,
  Eye,
  GraduationCap,
  MoreHorizontal,
  PlayCircle,
  ReceiptText,
  Search,
  SearchX,
  UserRound,
  X,
} from "lucide-react";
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
import { useSalesEnrollments } from "@/hooks/useSalesAgentPortal";
import { formatNumber, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { type EnrollmentRow, type EnrollmentsQuery } from "@/api/sales";
import { useCourseOptions } from "../useSalesPreferences";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { AdminPagination } from "../../admin/common/AdminPagination";
import { DateRangeFilter } from "../../admin/common/DateRangeFilter";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { PageViewTabs } from "../PageViewTabs";
import { CustomerActionSheet } from "../customers/CustomerActions";
import { EnrollmentDrawer } from "./EnrollmentDrawer";
import { EnrollmentProgress } from "./EnrollmentProgress";
import { STAGE, shortDay } from "./enrollmentMeta";

const th =
  "whitespace-nowrap px-4 py-3 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground first:pl-5 last:pr-5";
const td = "px-4 py-3 align-middle first:pl-5 last:pr-5";

const EMPTY_FILTERS: Pick<EnrollmentsQuery, "q" | "course" | "status" | "date"> = {
  q: "",
  course: "all",
  status: "all",
  date: { preset: "all" },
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

export function EnrollmentsPage({
  state,
  selectedId,
  onChange,
  onSelect,
}: {
  state: EnrollmentsQuery;
  selectedId: string | null;
  onChange: (patch: Partial<EnrollmentsQuery>) => void;
  onSelect: (id: string | null) => void;
}) {
  const courseOptions = useCourseOptions(false);
  const navigate = useNavigate();
  const q = useSalesEnrollments(state);
  const d = q.data;
  const k = d?.kpis;
  const [placing, setPlacing] = useState<{ customerId: string; name: string } | null>(null);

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
    state.status !== "all" ||
    state.date.preset !== "all";
  const reset = () => {
    setText("");
    onChange(EMPTY_FILTERS);
  };
  const pageCount = Math.max(1, Math.ceil((d?.total ?? 0) / state.pageSize));
  const range = d?.rangeLabel ?? "";
  const place = (r: Pick<EnrollmentRow, "customerId" | "student">) =>
    setPlacing({ customerId: r.customerId, name: r.student });

  return (
    <PageContainer>
      <PageHeader
        title="Enrollments"
        description="Track customer course enrollments and learning status."
      />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load enrollments"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <div className="space-y-6" aria-busy={q.fetching}>
          <section
            aria-label="Enrollment summary"
            className="grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 xl:grid-cols-4"
          >
            <AdminKpiCard
              label="Total Enrollments"
              value={formatNumber(k?.total ?? 0)}
              hint={`Seats sold · ${range.toLowerCase()}`}
              icon={<GraduationCap />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Active"
              value={formatNumber(k?.active ?? 0)}
              hint={`${k?.inClass ?? 0} in class now · ${k?.upcoming ?? 0} starting soon`}
              icon={<PlayCircle />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Completed"
              value={formatNumber(k?.completed ?? 0)}
              hint={
                k?.total
                  ? `${((k.completed / k.total) * 100).toFixed(0)}% · certificates issued`
                  : "Certificates issued"
              }
              icon={<CircleCheck />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Pending"
              value={formatNumber(k?.pending ?? 0)}
              hint={`${k?.awaitingPayment ?? 0} awaiting payment · ${(k?.pending ?? 0) - (k?.awaitingPayment ?? 0)} ${(k?.pending ?? 0) - (k?.awaitingPayment ?? 0) === 1 ? "needs" : "need"} a batch`}
              icon={<Clock />}
              loading={q.loading}
              error={q.error}
            />
          </section>

          <PageViewTabs
            label="Enrollment status"
            value={state.status}
            onChange={(status) => onChange({ status })}
            tabs={[
              { value: "all", label: "All", count: k?.total },
              { value: "pending", label: "Pending", count: k?.pending },
              { value: "upcoming", label: "Starting soon", count: k?.upcoming },
              { value: "active", label: "In progress", count: k?.inClass },
              { value: "completed", label: "Completed", count: k?.completed },
            ]}
          />
          <section
            aria-labelledby="enrollments-title"
            className="rounded-xl border border-border bg-card"
          >
            <div className="space-y-3 border-b border-border px-5 py-4">
              <div>
                <h2 id="enrollments-title" className="text-sm font-semibold">
                  All enrollments
                </h2>
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {d
                    ? `${formatNumber(d.total)} enrollment${d.total === 1 ? "" : "s"}${filtered ? ` ${d.total === 1 ? "matches" : "match"} your filters` : ""} · newest first`
                    : "Loading enrollments…"}
                </p>
              </div>
              <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
                <div className="relative w-full lg:max-w-72">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    aria-label="Search students"
                    placeholder="Student, customer ID, enrollment or order ID"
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
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            ) : !d || d.rows.length === 0 ? (
              <div className="py-8">
                <EmptyState
                  icon={<SearchX className="size-5 text-muted-foreground" />}
                  title={filtered ? "No enrollments match" : "No enrollments yet"}
                  description={
                    filtered
                      ? "Try a different student, course, status or date range."
                      : "Every course you sell appears here as an enrollment."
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
                        <th className={th}>Student</th>
                        <th className={th}>Course</th>
                        <th className={th}>Enrollment ID</th>
                        <th className={th}>Order</th>
                        <th className={th}>Enrollment Date</th>
                        <th className={th}>Progress</th>
                        <th className={th}>Status</th>
                        <th className={cn(th, "text-right")}>
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {d.rows.map((r) => {
                        const st = STAGE[r.stage];
                        const canPlace = r.stage === "pending" && r.payment !== "pending";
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
                              <div className="flex items-center gap-3">
                                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-[11px] font-semibold text-primary">
                                  {initials(r.student)}
                                </span>
                                <span className="min-w-0">
                                  <Link
                                    to="/sales-agent/customers/$id"
                                    params={{ id: r.customerId }}
                                    className="block whitespace-nowrap rounded-sm font-medium outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/30"
                                  >
                                    {r.student}
                                  </Link>
                                  <span className="block font-mono text-[11px] text-muted-foreground">
                                    {r.customerId}
                                  </span>
                                </span>
                              </div>
                            </td>
                            <td className={cn(td, "max-w-[240px]")}>
                              <span className="line-clamp-1">{r.course}</span>
                              <span className="block text-[11px] text-muted-foreground">
                                {r.startsAt
                                  ? `Proposed start ${shortDay(r.startsAt)}`
                                  : "No start date proposed"}
                              </span>
                            </td>
                            <td className={td}>
                              <button
                                type="button"
                                onClick={() => onSelect(r.id)}
                                aria-label={`Open enrollment ${r.id}`}
                                className="whitespace-nowrap rounded-sm font-mono text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/30"
                              >
                                {r.id}
                              </button>
                            </td>
                            <td className={td}>
                              <Link
                                to="/sales-agent/orders"
                                search={{ order: r.orderId ?? undefined, date: "all" }}
                                className="whitespace-nowrap rounded-sm font-mono text-xs text-muted-foreground outline-none hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring/30"
                              >
                                {r.orderId}
                              </Link>
                            </td>
                            <td
                              className={cn(td, "whitespace-nowrap text-xs text-muted-foreground")}
                            >
                              {shortDay(r.enrolledAt)}
                            </td>
                            <td className={td}>
                              <EnrollmentProgress row={r} />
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
                                <DropdownMenuContent align="end" className="w-48">
                                  <DropdownMenuItem onSelect={() => onSelect(r.id)}>
                                    <Eye className="size-4" />
                                    View details
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    onSelect={() =>
                                      void navigate({
                                        to: "/sales-agent/customers/$id",
                                        params: { id: r.customerId },
                                      })
                                    }
                                  >
                                    <UserRound className="size-4" />
                                    View student
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onSelect={() =>
                                      void navigate({
                                        to: "/sales-agent/orders",
                                        search: { order: r.orderId ?? undefined, date: "all" },
                                      })
                                    }
                                  >
                                    <ReceiptText className="size-4" />
                                    View order
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onSelect={() =>
                                      void navigate({
                                        to: "/sales-agent/customers/$id",
                                        params: { id: r.customerId },
                                        search: { tab: "courses" },
                                      })
                                    }
                                  >
                                    <BookOpen className="size-4" />
                                    View course
                                  </DropdownMenuItem>
                                  {canPlace ? (
                                    <>
                                      <DropdownMenuSeparator />
                                      <DropdownMenuItem onSelect={() => place(r)}>
                                        <GraduationCap className="size-4" />
                                        Propose start date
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
                    label="Enrollments pagination"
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

      <EnrollmentDrawer
        id={selectedId}
        onClose={() => onSelect(null)}
        onPlace={(e) => place(e.row)}
      />
      <CustomerActionSheet
        target={placing ? { ...placing, action: "enroll" } : null}
        onClose={() => setPlacing(null)}
      />
    </PageContainer>
  );
}
