import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  BookOpen,
  CircleCheck,
  Clock,
  Eye,
  ListChecks,
  MoreHorizontal,
  PlayCircle,
  ReceiptText,
  Search,
  SearchX,
  X,
  XCircle,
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
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useStudentEnrollments } from "@/hooks/useStudentPortal";
import { dateRangeBounds } from "@/lib/dateRange";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { StudentEnrollment } from "@/api/learner";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { DateRangeFilter } from "../../admin/common/DateRangeFilter";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { PageViewTabs } from "../../sales-agent/PageViewTabs";
import { CourseCover } from "../dashboard/CourseCover";
import { FilterSelect } from "../FilterSelect";
import { LmsProgressUnavailable } from "@/components/common/LmsProgressUnavailable";
import { StudentEnrollmentDrawer } from "./StudentEnrollmentDrawer";
import {
  dayDate,
  EMPTY_ENROLLMENT_FILTERS,
  ENROLLMENT_STATUS,
  ENROLLMENT_STATUSES,
  LMS_STATE,
  type EnrollmentsState,
} from "../studentMeta";

const th =
  "whitespace-nowrap px-4 py-3 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground first:pl-5 last:pr-5";
const td = "px-4 py-3 align-middle first:pl-5 last:pr-5";

function RowActions({ e, onView }: { e: StudentEnrollment; onView: () => void }) {
  const open = e.access === "open" || e.access === "read_only";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label={`Actions for ${e.id}`}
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
        {e.access === "open" ? (
          <DropdownMenuItem asChild>
            <Link to="/student/courses/$courseId" params={{ courseId: e.courseId }}>
              <PlayCircle className="size-4" />
              Continue Course
            </Link>
          </DropdownMenuItem>
        ) : null}
        {open ? (
          <DropdownMenuItem asChild>
            <Link to="/student/courses/$courseId" params={{ courseId: e.courseId }}>
              <BookOpen className="size-4" />
              View Course
            </Link>
          </DropdownMenuItem>
        ) : null}
        {e.order ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link to="/student/orders" search={{ order: e.order.id }}>
                <ReceiptText className="size-4" />
                View Order
              </Link>
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function matches(e: StudentEnrollment, q: string) {
  if (!q) return true;
  const n = q.toLowerCase();
  return [e.id, e.course, e.code, e.order?.id ?? "", e.awardingBody].some((f) =>
    f.toLowerCase().includes(n),
  );
}

export function StudentEnrollmentsPage({
  state,
  selectedId,
  onChange,
  onSelect,
}: {
  state: EnrollmentsState;
  selectedId: string | null;
  onChange: (patch: Partial<EnrollmentsState>) => void;
  onSelect: (id: string | null) => void;
}) {
  const q = useStudentEnrollments();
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

  const courses = useMemo(() => [...new Set((all ?? []).map((e) => e.course))].sort(), [all]);
  const course = all && !courses.includes(state.course) ? "all" : state.course;

  const rows = useMemo(() => {
    const bounds = dateRangeBounds(state.date);
    return (all ?? []).filter((e) => {
      const t = new Date(e.enrolledAt).getTime();
      return (
        matches(e, text.trim()) &&
        (state.status === "all" || e.status === state.status) &&
        (course === "all" || e.course === course) &&
        (!bounds || (t >= bounds[0] && t < bounds[1]))
      );
    });
  }, [all, text, state.status, state.date, course]);

  const count = (s: StudentEnrollment["status"]) =>
    (all ?? []).filter((e) => e.status === s).length;
  const filtered =
    text.trim() !== "" || state.status !== "all" || course !== "all" || state.date.preset !== "all";
  const reset = () => {
    setText("");
    onChange(EMPTY_ENROLLMENT_FILTERS);
  };

  return (
    <PageContainer>
      <PageHeader title="My Enrollments" description="View all your course enrollments." />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load your enrollments"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <div className="space-y-6">
          <section
            aria-label="Enrollment summary"
            className="grid grid-cols-2 gap-x-6 gap-y-6 sm:gap-x-8 xl:grid-cols-4"
          >
            <AdminKpiCard
              label="Total Enrollments"
              value={formatNumber(all?.length ?? 0)}
              hint={`${count("pending")} pending${count("suspended") ? ` · ${count("suspended")} suspended` : ""}`}
              icon={<ListChecks />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Active"
              value={formatNumber(count("active"))}
              hint={`${(all ?? []).filter((e) => e.status === "active" && e.lms.state === "ready").length} ready to start`}
              icon={<PlayCircle />}
              loading={q.loading}
            />
            <AdminKpiCard
              label="Completed"
              value={formatNumber(count("completed"))}
              hint="Completed by TST"
              icon={<CircleCheck />}
              loading={q.loading}
            />
            <AdminKpiCard
              label="Cancelled"
              value={formatNumber(count("cancelled"))}
              hint="No longer available"
              icon={<XCircle />}
              loading={q.loading}
            />
          </section>

          <PageViewTabs
            label="Enrollment status"
            value={state.status}
            onChange={(status) => onChange({ status })}
            className="-mb-2 max-w-full overflow-x-auto scrollbar-slim"
            tabs={[
              { value: "all", label: "All", count: all?.length },
              ...ENROLLMENT_STATUSES.map((s) => ({
                value: s,
                label: ENROLLMENT_STATUS[s].label,
                count: all ? count(s) : undefined,
              })),
            ]}
          />

          <section
            aria-labelledby="enrollments-title"
            className="rounded-xl border border-border bg-card"
          >
            <div className="space-y-3 border-b border-border px-5 py-4">
              <div>
                <h2 id="enrollments-title" className="text-sm font-semibold">
                  Enrollment history
                </h2>
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {all
                    ? `${formatNumber(rows.length)} enrollment${rows.length === 1 ? "" : "s"}${
                        filtered ? ` ${rows.length === 1 ? "matches" : "match"} your filters` : ""
                      } · newest first`
                    : "Loading enrollments…"}
                </p>
              </div>
              <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
                <div className="relative w-full lg:max-w-72">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    aria-label="Search enrollments"
                    placeholder="Course, enrollment or order ID"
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
                    options={ENROLLMENT_STATUSES.map((s) => ({
                      value: s,
                      label: ENROLLMENT_STATUS[s].label,
                    }))}
                    onChange={(v) => onChange({ status: v as EnrollmentsState["status"] })}
                    className="sm:w-36"
                  />
                  <FilterSelect
                    label="Course"
                    value={course}
                    all="All courses"
                    options={courses.map((c) => ({ value: c, label: c }))}
                    onChange={(v) => onChange({ course: v })}
                    className="sm:w-52"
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
                  title={filtered ? "No enrollments match" : "No enrollments yet"}
                  description={
                    filtered
                      ? "Try a different course, status or date range."
                      : "Courses you enroll in will appear here."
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
                <table className="w-full min-w-[920px] text-sm">
                  <thead className="border-b border-border bg-surface/60">
                    <tr>
                      <th className={th}>Enrollment ID</th>
                      <th className={th}>Course</th>
                      <th className={th}>Enrollment Date</th>
                      <th className={th}>Progress</th>
                      <th className={th}>Status</th>
                      <th className={th}>Completion Date</th>
                      <th className={cn(th, "text-right")}>
                        <span className="sr-only sm:not-sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {rows.map((e) => {
                      const st = ENROLLMENT_STATUS[e.status];
                      const open = e.status !== "cancelled" && e.status !== "pending";
                      return (
                        <tr
                          key={e.id}
                          onClick={() => onSelect(e.id)}
                          className={cn(
                            "cursor-pointer transition-colors hover:bg-surface/70",
                            selectedId === e.id && "bg-primary-soft/40",
                          )}
                        >
                          <td className={td}>
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                onSelect(e.id);
                              }}
                              className="rounded font-mono text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/30"
                              aria-label={`View enrollment ${e.id}`}
                            >
                              {e.id}
                            </button>
                          </td>
                          <td className={td}>
                            <div className="flex min-w-0 items-center gap-3">
                              <CourseCover
                                course={e}
                                size="xs"
                                className="size-9 shrink-0 rounded-lg"
                              />
                              <div className="min-w-0">
                                <p className="max-w-56 truncate font-medium" title={e.course}>
                                  {e.course}
                                </p>
                                <p className="text-xs text-muted-foreground">{e.awardingBody}</p>
                              </div>
                            </div>
                          </td>
                          <td className={cn(td, "whitespace-nowrap")}>{dayDate(e.enrolledAt)}</td>
                          <td className={td}>
                            {open ? (
                              <LmsProgressUnavailable className="w-36" />
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className={td}>
                            <ToneBadge tone={st.tone} label={st.label} />
                          </td>
                          <td className={cn(td, "whitespace-nowrap")}>
                            {e.completedAt ? (
                              dayDate(e.completedAt)
                            ) : (
                              <span className="text-muted-foreground">
                                {e.status === "active" ? (
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="size-3" />
                                    {LMS_STATE[e.lms.state].label}
                                  </span>
                                ) : (
                                  "—"
                                )}
                              </span>
                            )}
                          </td>
                          <td className={cn(td, "text-right")}>
                            <RowActions e={e} onView={() => onSelect(e.id)} />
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
      <StudentEnrollmentDrawer id={selectedId} enrollments={all} onClose={() => onSelect(null)} />
    </PageContainer>
  );
}
