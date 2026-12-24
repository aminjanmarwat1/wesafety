import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Award,
  Ban,
  BookOpen,
  CircleCheck,
  ClipboardCheck,
  Clock,
  CreditCard,
  Flag,
  History,
  PauseCircle,
  Pencil,
  PlayCircle,
  Receipt,
  RotateCcw,
  UserRound,
} from "lucide-react";
import type { EnrollmentDetail } from "@/api/enrollments";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer } from "@/components/layout/PageContainer";
import { DataCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, ErrorState } from "@/components/common/states";
import { useEnrollment } from "@/hooks/useAdminEnrollments";
import { useCan } from "@/hooks/useCan";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { formatRelative } from "../activity/activityMeta";
import { LmsSyncCard } from "../lms/LmsSyncCard";
import { useBreadcrumbLabel } from "../breadcrumbContext";
import { formatDateTime } from "../orders/orderMeta";
import { StudentAvatar } from "../students/StudentBits";
import { formatDay } from "../students/studentMeta";
import { EnrollmentStatusBadge, ProgressBar } from "./EnrollmentBits";
import { activateLabel, canActivate, canCancel, canComplete, canSuspend } from "./enrollmentMeta";
import { useEnrollmentActions } from "./useEnrollmentActions";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium text-foreground">{children}</dd>
    </div>
  );
}

const TIMELINE_ICON: Record<
  EnrollmentDetail["timeline"][number]["kind"],
  { icon: ReactNode; tone: string }
> = {
  enrolled: { icon: <ClipboardCheck className="size-4" />, tone: "bg-primary-soft text-primary" },
  payment: { icon: <CreditCard className="size-4" />, tone: "bg-success-soft text-success" },
  started: { icon: <PlayCircle className="size-4" />, tone: "bg-info-soft text-info" },
  suspended: {
    icon: <PauseCircle className="size-4" />,
    tone: "bg-orange-50 text-orange-700 dark:bg-orange-950/40 dark:text-orange-300",
  },
  reactivated: { icon: <RotateCcw className="size-4" />, tone: "bg-info-soft text-info" },
  completed: { icon: <CircleCheck className="size-4" />, tone: "bg-success-soft text-success" },
  certificate: {
    icon: <Award className="size-4" />,
    tone: "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
  },
  cancelled: { icon: <Ban className="size-4" />, tone: "bg-destructive-soft text-destructive" },
};

const DURATION_UNIT: Record<string, [string, string]> = {
  hours: ["hour", "hours"],
  days: ["day", "days"],
  weeks: ["week", "weeks"],
  months: ["month", "months"],
};
const DELIVERY: Record<string, string> = {
  online: "Online",
  live_virtual: "Live online",
  classroom: "Classroom",
  blended: "Blended",
};

function Details({
  detail,
  onAction,
}: {
  detail: EnrollmentDetail;
  onAction: ReturnType<typeof useEnrollmentActions>["run"];
}) {
  const can = useCan();
  const { enrollment, student, course } = detail;
  const order = enrollment.order;
  const unit = DURATION_UNIT[course.durationUnit] ?? ["", ""];

  return (
    <>
      <section className="mb-6 rounded-xl border border-border bg-card p-5 shadow-card sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{student.name}</h1>
              <span className="text-muted-foreground">in</span>
              <span className="text-xl font-semibold tracking-tight sm:text-2xl">
                {enrollment.courseTitle}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span className="font-mono text-xs">{enrollment.id}</span>
              <EnrollmentStatusBadge status={enrollment.status} />
              <span>
                {enrollment.intakeLabel ? `${enrollment.intakeLabel} intake · ` : ""}enrolled{" "}
                {formatDay(enrollment.enrolledAt)}
              </span>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link to="/admin/enrollments">
                <ArrowLeft className="size-4" />
                All enrollments
              </Link>
            </Button>
            {can("enrollments.edit") ? (
              <Button variant="outline" size="sm" onClick={() => onAction("edit", enrollment)}>
                <Pencil className="size-4" />
                Edit
              </Button>
            ) : null}
            {can("enrollments.edit") && canSuspend(enrollment.status) ? (
              <Button variant="outline" size="sm" onClick={() => onAction("suspend", enrollment)}>
                <PauseCircle className="size-4" />
                Suspend
              </Button>
            ) : null}
            {can("enrollments.edit") && canActivate(enrollment.status) ? (
              <Button variant="outline" size="sm" onClick={() => onAction("activate", enrollment)}>
                <RotateCcw className="size-4" />
                {activateLabel(enrollment.status)}
              </Button>
            ) : null}
            {can("enrollments.cancel") && canCancel(enrollment.status) ? (
              <Button
                variant="outline"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={() => onAction("cancel", enrollment)}
              >
                <Ban className="size-4" />
                Cancel enrollment
              </Button>
            ) : null}
            {can("enrollments.complete") && canComplete(enrollment.status) ? (
              <Button size="sm" onClick={() => onAction("complete", enrollment)}>
                <CircleCheck className="size-4" />
                Mark completed
              </Button>
            ) : null}
          </div>
        </div>
        <div className="mt-5 border-t border-border pt-4">
          <ProgressBar
            value={enrollment.progress}
            status={enrollment.status}
            label="Course progress"
            size="lg"
          />
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <DataCard title="Student">
              <div className="flex items-start gap-3">
                <StudentAvatar id={student.id} name={student.name} />
                <div className="min-w-0 flex-1">
                  <Link
                    to="/admin/students/$id"
                    params={{ id: student.id }}
                    className="font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
                  >
                    {student.name}
                  </Link>
                  <p className="truncate text-sm text-muted-foreground">{student.email}</p>
                  <p className="text-sm text-muted-foreground">
                    {student.id}
                    {student.phone ? ` · ${student.phone}` : ""}
                    {student.city ? ` · ${student.city}` : ""}
                  </p>
                  <div className="mt-2">
                    <StatusBadge status={student.status} />
                  </div>
                </div>
              </div>
            </DataCard>
            <DataCard title="Course">
              <div className="flex items-start gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
                  <BookOpen className="size-4" />
                </span>
                <div className="min-w-0">
                  <Link
                    to="/admin/courses/$id"
                    params={{ id: String(course.id) }}
                    className="font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
                  >
                    {course.title}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {course.code} · <span className="capitalize">{course.status}</span>
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {enrollment.instructorName ?? "No trainer assigned"} ·{" "}
                    {DELIVERY[course.deliveryMode] ?? course.deliveryMode}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {course.durationValue
                      ? `${course.durationValue} ${unit[course.durationValue === 1 ? 0 : 1]}`
                      : "Duration not set"}
                    {course.durationHours ? ` · ${course.durationHours} guided hours` : ""}
                  </p>
                </div>
              </div>
            </DataCard>
          </div>

          <DataCard
            title="Staff-recorded progress"
            description="A percentage recorded by TST staff, not learning progress from the LMS (no LMS progress contract yet)."
          >
            <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: "Staff-recorded", value: `${enrollment.progress}% (not LMS)` },
                {
                  label: "Started",
                  value: enrollment.startedAt ? formatDay(enrollment.startedAt) : "Not yet",
                },
                {
                  label: enrollment.expectedCompletionEstimated
                    ? "Planned finish (est.)"
                    : "Planned finish",
                  value: enrollment.expectedCompletionAt
                    ? formatDay(enrollment.expectedCompletionAt)
                    : "—",
                },
                { label: "Last updated", value: formatRelative(enrollment.updatedAt) },
              ].map((stat) => (
                <div key={stat.label} className="rounded-lg border border-border px-3 py-2.5">
                  <p className="tabular text-lg font-semibold">{stat.value}</p>
                  <p className="text-xs text-muted-foreground">{stat.label}</p>
                </div>
              ))}
            </div>
            {course.modules.length ? (
              <ul className="space-y-2">
                {course.modules.map((module, index) => (
                  <li
                    key={`${module.title}-${index}`}
                    className="flex items-center justify-between gap-4 text-sm"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="size-4 shrink-0 rounded-full border-2 border-muted"
                        aria-hidden="true"
                      />
                      <span className="truncate">
                        {index + 1}. {module.title}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {module.durationHours ? `${module.durationHours} h` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                This course has no syllabus outline yet.
              </p>
            )}
            <p className="mt-4 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Clock className="size-3.5" />
              {enrollment.status === "completed" && enrollment.completedAt
                ? `Completed ${formatDay(enrollment.completedAt)}`
                : enrollment.status === "cancelled" && enrollment.cancelledAt
                  ? `Cancelled ${formatDay(enrollment.cancelledAt)}${enrollment.cancelReason ? ` — ${enrollment.cancelReason}` : ""}`
                  : enrollment.status === "suspended" && enrollment.suspendedAt
                    ? `Suspended ${formatDay(enrollment.suspendedAt)}`
                    : enrollment.expectedCompletionAt
                      ? `Planned finish ${formatDay(enrollment.expectedCompletionAt)}`
                      : "No planned finish date"}
            </p>
          </DataCard>

          <DataCard title="Activity" description="Changes to this enrollment" padded={false}>
            {detail.activity.length === 0 ? (
              <EmptyState
                className="py-8"
                icon={<History className="size-5" />}
                title="No changes yet"
                description="Updates, status changes and progress appear here."
              />
            ) : (
              <ul className="divide-y divide-border">
                {detail.activity.map((item) => (
                  <li key={item.id} className="flex items-start gap-3 px-5 py-3">
                    <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                      {item.action.endsWith("progress_updated") ? (
                        <Flag className="size-4" />
                      ) : (
                        <History className="size-4" />
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm">{item.text}</span>
                      <span className="block text-xs text-muted-foreground">
                        {formatDateTime(item.at)} · {formatRelative(item.at)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </DataCard>
        </div>

        <div className="space-y-4">
          <DataCard title="Enrollment timeline">
            <ol>
              {detail.timeline.map((event, index) => {
                const { icon, tone } = TIMELINE_ICON[event.kind];
                return (
                  <li key={event.id} className="relative flex gap-3 pb-5 last:pb-0">
                    {index < detail.timeline.length - 1 ? (
                      <span
                        className="absolute bottom-0 left-4 top-9 w-px bg-border"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span
                      className={cn(
                        "relative z-10 grid size-8 shrink-0 place-items-center rounded-full",
                        tone,
                      )}
                    >
                      {icon}
                    </span>
                    <div className="min-w-0 pt-1">
                      <p className="text-sm">{event.text}</p>
                      <p className="text-xs text-muted-foreground">{formatDay(event.at)}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </DataCard>

          <DataCard title="Details">
            <dl>
              <Row label="Source">{enrollment.sourceLabel}</Row>
              <Row label="Trainer">{enrollment.instructorName ?? "Unassigned"}</Row>
              <Row label="Certificate">
                {enrollment.certificate.status === "issued"
                  ? enrollment.certificate.code
                  : enrollment.certificate.status === "eligible"
                    ? "Eligible — not issued yet"
                    : course.certificate
                      ? "On completion"
                      : "Not offered"}
              </Row>
            </dl>
            {enrollment.notes ? (
              <p className="mt-3 whitespace-pre-line rounded-lg bg-surface/60 px-3 py-2 text-sm text-muted-foreground">
                {enrollment.notes}
              </p>
            ) : null}
          </DataCard>

          <DataCard title="Order">
            {order ? (
              <dl>
                <Row label="Order">
                  <span className="font-mono text-xs">{order.number}</span>
                </Row>
                <Row label="Status">
                  <span className="capitalize">{order.status}</span>
                </Row>
                {order.placedAt ? <Row label="Placed">{formatDay(order.placedAt)}</Row> : null}
                <Row label="Amount">{formatCurrency(order.total)}</Row>
              </dl>
            ) : (
              <EmptyState
                className="py-6"
                icon={<Receipt className="size-5" />}
                title="No order"
                description="This enrollment has no linked order."
              />
            )}
          </DataCard>

          <DataCard title="Payment">
            {order ? (
              <dl>
                <Row label="Status">
                  <span className="capitalize">{order.paymentStatus ?? "No payment recorded"}</span>
                </Row>
                <Row label="Paid">
                  {order.paidAt ? (
                    formatDay(order.paidAt)
                  ) : (
                    <span className="text-warning-foreground">Not paid yet</span>
                  )}
                </Row>
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">No payment recorded.</p>
            )}
          </DataCard>

          <LmsSyncCard enrollmentId={enrollment.id} status={enrollment.status} lms={detail.lms} />
        </div>
      </div>
    </>
  );
}

export function EnrollmentDetailPage({ id }: { id: string }) {
  const detail = useEnrollment(id);
  const actions = useEnrollmentActions();
  useBreadcrumbLabel(id, detail.data?.enrollment.id);

  return (
    <PageContainer>
      {detail.loading ? (
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-36 rounded-xl" />
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Skeleton className="h-96 rounded-xl xl:col-span-2" />
            <Skeleton className="h-96 rounded-xl" />
          </div>
        </div>
      ) : detail.error ? (
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <ErrorState onRetry={detail.refetch} />
        </div>
      ) : !detail.data ? (
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <EmptyState
            icon={<UserRound className="size-5" />}
            title="Enrollment not found"
            description={`There's no enrollment with ID ${id}.`}
            action={
              <Button asChild variant="outline" size="sm">
                <Link to="/admin/enrollments">Back to all enrollments</Link>
              </Button>
            }
          />
        </div>
      ) : (
        <Details detail={detail.data} onAction={actions.run} />
      )}
      {actions.dialogs}
    </PageContainer>
  );
}
