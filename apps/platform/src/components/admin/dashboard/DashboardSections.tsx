import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BadgeCheck,
  Banknote,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  GraduationCap,
  LogIn,
  Megaphone,
  RotateCcw,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  UserPlus,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { DataCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { CurrencyDisplay } from "@/components/common/financial";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { formatCurrency, formatNumber, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import type {
  ActivityKind,
  PendingTask,
  RecentEnrollment,
  RecentOrder,
  StudentActivity,
  TaskPriority,
  TaskType,
  TodaySummary,
  TopAffiliate,
  TopCourse,
} from "@/api/analytics";

export interface SectionState {
  loading: boolean;
  error: boolean;
  onRetry: () => void;
}

function formatAgo(minutes: number) {
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / 1440)}d ago`;
}

/** Shared loading → error → empty → content switch used by every section card. */
function SectionBody({
  state,
  isEmpty,
  empty,
  rows = 5,
  children,
}: {
  state: SectionState;
  isEmpty: boolean;
  empty: { title: string; description: string; icon?: ReactNode };
  rows?: number;
  children: ReactNode;
}) {
  if (state.loading) return <LoadingState rows={rows} />;
  if (state.error) return <ErrorState onRetry={state.onRetry} />;
  if (isEmpty)
    return <EmptyState title={empty.title} description={empty.description} icon={empty.icon} />;
  return <>{children}</>;
}

export function RecentOrdersCard({
  orders,
  state,
}: {
  orders: RecentOrder[];
  state: SectionState;
}) {
  return (
    <DataCard
      title="Recent Orders"
      description="Latest course purchases"
      padded={false}
      className="xl:col-span-2"
    >
      <SectionBody
        state={state}
        isEmpty={orders.length === 0}
        empty={{
          title: "No orders yet",
          description: "New course purchases will appear here.",
          icon: <ShoppingCart className="size-5" />,
        }}
      >
        <div className="relative overflow-x-auto scrollbar-slim">
          <table className="w-full min-w-[600px] text-sm">
            <thead>
              <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
                <th scope="col" className="px-5 py-3 text-left font-semibold">
                  Order
                </th>
                <th scope="col" className="px-5 py-3 text-left font-semibold">
                  Course
                </th>
                <th scope="col" className="px-5 py-3 text-right font-semibold">
                  Amount
                </th>
                <th scope="col" className="px-5 py-3 text-left font-semibold">
                  Status
                </th>
                <th scope="col" className="px-5 py-3 text-right font-semibold">
                  Placed
                </th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr
                  key={order.id}
                  className="border-b border-border/70 last:border-0 hover:bg-surface/70"
                >
                  <td className="px-5 py-3">
                    <p className="font-medium text-foreground">{order.student}</p>
                    <p className="text-xs text-muted-foreground">{order.id}</p>
                  </td>
                  <td className="max-w-[240px] truncate px-5 py-3 text-muted-foreground">
                    {order.course}
                  </td>
                  <td className="tabular px-5 py-3 text-right">
                    <CurrencyDisplay amount={order.amount} />
                  </td>
                  <td className="px-5 py-3">
                    <StatusBadge
                      status={order.status === "pending" ? order.paymentStatus : order.status}
                    />
                  </td>
                  <td className="whitespace-nowrap px-5 py-3 text-right text-xs text-muted-foreground">
                    {formatAgo(order.minutesAgo)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionBody>
    </DataCard>
  );
}

export function RecentEnrollmentsCard({
  enrollments,
  state,
}: {
  enrollments: RecentEnrollment[];
  state: SectionState;
}) {
  return (
    <DataCard title="Recent Enrollments" description="Newest course enrollments" padded={false}>
      <SectionBody
        state={state}
        isEmpty={enrollments.length === 0}
        empty={{
          title: "No enrollments yet",
          description: "Enrollment requests will appear here.",
          icon: <GraduationCap className="size-5" />,
        }}
      >
        <ul className="divide-y divide-border px-5">
          {enrollments.map((enrollment) => (
            <li
              key={enrollment.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">{enrollment.student}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {enrollment.course} · {enrollment.intake}
                </p>
              </div>
              <div className="flex flex-col items-end gap-1">
                <StatusBadge status={enrollment.status} />
                <span className="text-[11px] text-muted-foreground">
                  {formatAgo(enrollment.minutesAgo)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </SectionBody>
    </DataCard>
  );
}

const activityIcons: Record<ActivityKind, { icon: ReactNode; className: string }> = {
  registration: {
    icon: <UserPlus className="size-4" />,
    className: "bg-primary-soft text-primary",
  },
  enrollment: { icon: <GraduationCap className="size-4" />, className: "bg-info-soft text-info" },
  payment: { icon: <CreditCard className="size-4" />, className: "bg-success-soft text-success" },
  completion: {
    icon: <BadgeCheck className="size-4" />,
    className: "bg-success-soft text-success",
  },
  login: { icon: <LogIn className="size-4" />, className: "bg-muted text-muted-foreground" },
};

export function StudentActivityCard({
  activity,
  state,
}: {
  activity: StudentActivity[];
  state: SectionState;
}) {
  return (
    <DataCard
      title="Recent Student Activity"
      description="Registrations, enrollments, payments and sign-ins"
      padded={false}
    >
      <SectionBody
        state={state}
        isEmpty={activity.length === 0}
        empty={{
          title: "No recent activity",
          description: "Student actions will show up here as they happen.",
        }}
      >
        <ul className="divide-y divide-border px-5">
          {activity.map((item) => {
            const { icon, className } = activityIcons[item.kind];
            return (
              <li key={item.id} className="flex gap-3 py-3">
                <span
                  className={cn("grid size-8 shrink-0 place-items-center rounded-full", className)}
                >
                  {icon}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm text-foreground">
                    <span className="font-medium">{item.student}</span> {item.description}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {formatAgo(item.minutesAgo)}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      </SectionBody>
    </DataCard>
  );
}

export function TopCoursesCard({ courses, state }: { courses: TopCourse[]; state: SectionState }) {
  const maxRevenue = Math.max(1, ...courses.map((course) => course.revenue));
  return (
    <DataCard
      title="Top Performing Courses"
      description="Ranked by revenue in this period"
      padded={false}
    >
      <SectionBody
        state={state}
        isEmpty={courses.length === 0}
        rows={4}
        empty={{
          title: "No course sales yet",
          description: "Course performance will appear once orders come in.",
        }}
      >
        <ul className="divide-y divide-border px-5">
          {courses.map((course, index) => (
            <li key={course.id} className="py-3">
              <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
                <span className="grid size-6 place-items-center rounded-md bg-muted text-xs font-semibold text-muted-foreground">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{course.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatNumber(course.enrollments)} enrollments · {course.completionRate}%
                    completion
                  </p>
                </div>
                <CurrencyDisplay amount={course.revenue} compact className="text-sm" />
              </div>
              <div className="ml-9 mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${(course.revenue / maxRevenue) * 100}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      </SectionBody>
    </DataCard>
  );
}

export function TopAffiliatesCard({
  affiliates,
  state,
}: {
  affiliates: TopAffiliate[];
  state: SectionState;
}) {
  return (
    <DataCard title="Top Affiliates" description="Ranked by paid conversions" padded={false}>
      <SectionBody
        state={state}
        isEmpty={affiliates.length === 0}
        rows={4}
        empty={{
          title: "No affiliate conversions",
          description: "Affiliates will be ranked once referred students pay.",
          icon: <Megaphone className="size-5" />,
        }}
      >
        <ul className="divide-y divide-border px-5">
          {affiliates.map((affiliate) => (
            <li key={affiliate.id} className="flex items-center gap-3 py-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-[11px] font-semibold text-secondary-foreground">
                {initials(affiliate.name)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-foreground">
                  {affiliate.name}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {affiliate.code} · {affiliate.conversionRate}% conversion rate
                </span>
              </span>
              <span className="text-right">
                <span className="tabular block text-sm font-semibold text-foreground">
                  {formatNumber(affiliate.conversions)}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {formatCurrency(affiliate.revenue, { compact: true })}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </SectionBody>
    </DataCard>
  );
}

const taskIcons: Record<TaskType, ReactNode> = {
  enrollment: <GraduationCap className="size-4" />,
  payment: <ShieldCheck className="size-4" />,
  affiliate: <Megaphone className="size-4" />,
  payout: <Banknote className="size-4" />,
};

/** Opens the record behind a task in its module. */
function TaskLink({ task }: { task: PendingTask }) {
  const cls =
    "inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-border px-3 text-xs font-medium hover:bg-surface";
  const { to, id } = task.link;
  const label = (
    <>
      Review
      <ArrowRight className="size-3.5" />
    </>
  );
  if (to === "enrollment")
    return (
      <Link to="/admin/enrollments/$id" params={{ id }} className={cls}>
        {label}
      </Link>
    );
  if (to === "order")
    return (
      <Link to="/admin/orders/$id" params={{ id }} className={cls}>
        {label}
      </Link>
    );
  if (to === "affiliate")
    return (
      <Link to="/admin/affiliates/$id" params={{ id }} className={cls}>
        {label}
      </Link>
    );
  return (
    <Link to="/admin/payouts/$id" params={{ id }} className={cls}>
      {label}
    </Link>
  );
}

const priorityClasses: Record<TaskPriority, string> = {
  high: "bg-destructive-soft text-destructive border-destructive/20",
  medium: "bg-warning-soft text-warning-foreground border-warning/25",
  low: "bg-muted text-muted-foreground border-border",
};

export function PendingTasksCard({
  tasks,
  total,
  state,
}: {
  tasks: PendingTask[];
  total: number;
  state: SectionState;
}) {
  return (
    <DataCard
      title="Pending Tasks"
      description="Queues waiting on your team"
      padded={false}
      actions={
        !state.loading && !state.error ? (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
            {total} open
          </span>
        ) : undefined
      }
    >
      <SectionBody
        state={state}
        isEmpty={tasks.length === 0}
        rows={4}
        empty={{
          title: "You're all caught up",
          description: "No pending tasks right now.",
          icon: <CheckCircle2 className="size-5 text-success" />,
        }}
      >
        <ul className="divide-y divide-border px-5">
          {tasks.map((task) => (
            <li key={task.id} className="flex flex-wrap items-center gap-3 py-3 sm:flex-nowrap">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
                {taskIcons[task.type]}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-foreground">{task.title}</span>
                  <span
                    className={cn(
                      "rounded-full border px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide",
                      priorityClasses[task.priority],
                    )}
                  >
                    {task.priority}
                  </span>
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {task.detail} · {task.dueLabel}
                </span>
              </span>
              <TaskLink task={task} />
            </li>
          ))}
        </ul>
      </SectionBody>
    </DataCard>
  );
}

function SummaryStat({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="min-w-0 py-1 xl:px-5 xl:first:pl-0">
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className="text-subtle-foreground [&_svg]:size-3.5" aria-hidden="true">
          {icon}
        </span>
        <span className="truncate">{label}</span>
      </span>
      <span className="tabular mt-1 block text-xl font-semibold tracking-[-0.01em] text-foreground">
        {value}
      </span>
    </div>
  );
}

export function TodaySummaryCard({
  summary,
  state,
}: {
  summary: TodaySummary | undefined;
  state: SectionState;
}) {
  return (
    <section className="rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-7 place-items-center rounded-full bg-primary-soft text-primary">
            <Sparkles className="size-3.5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-foreground">Today's Summary</h2>
            <p className="text-xs text-muted-foreground">
              {new Date().toLocaleDateString("en-GB", {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
            </p>
          </div>
        </div>
      </div>

      <div className="px-6 pb-6 pt-5">
        {state.loading ? (
          <div
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
            aria-busy="true"
          >
            {Array.from({ length: 6 }).map((_, index) => (
              <Skeleton key={index} className="h-[58px] rounded-lg" />
            ))}
          </div>
        ) : state.error ? (
          <ErrorState onRetry={state.onRetry} />
        ) : !summary ||
          (summary.orders === 0 &&
            summary.registrations === 0 &&
            summary.paymentsToVerify === 0 &&
            summary.enrollmentsApproved === 0) ? (
          <EmptyState
            className="py-8"
            icon={<ClipboardCheck className="size-5" />}
            title="Nothing to report yet today"
            description="Today's registrations, orders and payments will be summarized here."
          />
        ) : (
          <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 xl:grid-cols-6 xl:gap-x-0 xl:divide-x xl:divide-border">
            <SummaryStat
              icon={<UserPlus className="size-4" />}
              label="New registrations"
              value={formatNumber(summary.registrations)}
            />
            <SummaryStat
              icon={<ShoppingCart className="size-4" />}
              label="Orders placed"
              value={formatNumber(summary.orders)}
            />
            <SummaryStat
              icon={<CreditCard className="size-4" />}
              label="Sales today"
              value={formatCurrency(summary.revenue, { compact: true })}
            />
            <SummaryStat
              icon={<GraduationCap className="size-4" />}
              label="Enrollments approved"
              value={formatNumber(summary.enrollmentsApproved)}
            />
            <SummaryStat
              icon={<ShieldCheck className="size-4" />}
              label="Payments to verify"
              value={formatNumber(summary.paymentsToVerify)}
            />
            <SummaryStat
              icon={<RotateCcw className="size-4" />}
              label="Refunds today"
              value={formatNumber(summary.refunds)}
            />
          </div>
        )}
      </div>
    </section>
  );
}
