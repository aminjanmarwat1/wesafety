import type { ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Archive,
  Award,
  BookOpen,
  CalendarRange,
  Clock,
  Copy,
  EyeOff,
  GraduationCap,
  Languages,
  Layers,
  Megaphone,
  MonitorPlay,
  MoreHorizontal,
  Pencil,
  Rocket,
  Star,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer } from "@/components/layout/PageContainer";
import { DataCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, ErrorState } from "@/components/common/states";
import { useCourseProfile } from "@/hooks/useAdminCourses";
import { useCan } from "@/hooks/useCan";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { intakeLabel } from "@/lib/intakes";
import type { CourseProfile } from "./courseTypes";
import { effectivePrice } from "./courseTypes";
import { formatRelative } from "../activity/activityMeta";
import { StudentAvatar } from "../students/StudentBits";
import { formatDay } from "../students/studentMeta";
import { CategoryBadge, CourseStatusBadge, CourseThumb } from "./CourseBits";
import { CourseNotFound } from "./CourseFormPages";
import { COURSE_TABS, COURSE_TAB_LABELS, type CourseTab } from "./courseMeta";
import { useCourseActions } from "./useCourseActions";
import { useBreadcrumbLabel } from "../breadcrumbContext";

function Detail({
  label,
  icon,
  children,
}: {
  label: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        {label}
      </dt>
      <dd className="mt-0.5 break-words text-sm font-medium text-foreground">{children || "—"}</dd>
    </div>
  );
}

function Metric({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: string;
  hint?: string;
  icon: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-card">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-muted-foreground">{label}</p>
        <span className="grid size-8 place-items-center rounded-lg bg-primary-soft text-primary">
          {icon}
        </span>
      </div>
      <p className="tabular mt-2 text-2xl font-semibold tracking-tight">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

const axisStyle = { fontSize: 12, fill: "var(--color-muted-foreground)" };
const tooltipStyle = {
  borderRadius: 10,
  border: "1px solid var(--color-border)",
  background: "var(--color-card)",
  color: "var(--color-card-foreground)",
  fontSize: 12,
};

// --- Tabs ---------------------------------------------------------------------------

function OverviewTab({ profile }: { profile: CourseProfile }) {
  const { course, stats, instructor } = profile;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          label="Students"
          value={formatNumber(stats.students)}
          hint={`${formatNumber(stats.activeEnrollments)} currently studying`}
          icon={<Users className="size-4" />}
        />
        <Metric
          label="Enrollments"
          value={formatNumber(stats.totalEnrollments)}
          hint={`${formatNumber(stats.completed)} completed`}
          icon={<GraduationCap className="size-4" />}
        />
        <Metric
          label="Completion rate"
          value={`${stats.completionRate}%`}
          hint={`Avg. staff-recorded progress ${stats.averageProgress}% (not LMS)`}
          icon={<Award className="size-4" />}
        />
        <Metric
          label="Revenue"
          value={formatCurrency(stats.revenue, { compact: true })}
          hint="From paid enrollments"
          icon={<Wallet className="size-4" />}
        />
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <DataCard title="About this course" className="xl:col-span-2">
          {course.subtitle ? (
            <p className="mb-2 text-sm font-medium text-foreground">{course.subtitle}</p>
          ) : null}
          <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
            {course.description || "No description yet. Add one before activating the course."}
          </p>
        </DataCard>
        <DataCard title="Instructor">
          {instructor ? (
            <div className="space-y-2">
              <p className="font-medium">{instructor.name}</p>
              <p className="text-xs text-muted-foreground">{instructor.title}</p>
              <p className="text-sm text-muted-foreground">{instructor.bio}</p>
              <Link
                to="/admin/courses/instructors"
                className="inline-block rounded-sm text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
              >
                View instructors
              </Link>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No instructor assigned.</p>
          )}
        </DataCard>
      </div>
    </div>
  );
}

function InformationTab({ profile }: { profile: CourseProfile }) {
  const { course, category } = profile;
  return (
    <DataCard title="Course information">
      <dl className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <Detail label="Course code">{course.code}</Detail>
        <Detail label="Course ID">
          <span className="font-mono text-xs">{course.id}</span>
        </Detail>
        <Detail label="Category">
          {category ? (
            <CategoryBadge name={category.name} color={category.color} />
          ) : (
            "Uncategorised"
          )}
        </Detail>
        <Detail label="Level" icon={<Layers className="size-3.5" />}>
          {course.level}
        </Detail>
        <Detail label="Delivery" icon={<MonitorPlay className="size-3.5" />}>
          {course.deliveryMode}
        </Detail>
        <Detail label="Duration" icon={<Clock className="size-3.5" />}>
          {course.durationWeeks} {course.durationWeeks === 1 ? "week" : "weeks"} · {course.hours}{" "}
          guided hours
        </Detail>
        <Detail label="Language" icon={<Languages className="size-3.5" />}>
          {course.language}
        </Detail>
        <Detail label="Awarding body" icon={<Award className="size-3.5" />}>
          {course.awardingBody}
        </Detail>
        <Detail label="Certificate">{course.certificate ? "Yes, on completion" : "No"}</Detail>
        <div className="sm:col-span-2 lg:col-span-3">
          <Detail label="Open intakes" icon={<CalendarRange className="size-3.5" />}>
            {course.intakes.length
              ? course.intakes.map(intakeLabel).join(", ")
              : "None — not open for enrollment"}
          </Detail>
        </div>
        <Detail label="Created">{formatDay(course.createdAt)}</Detail>
        <Detail label="First activated">
          {course.publishedAt ? formatDay(course.publishedAt) : "Not yet"}
        </Detail>
        <Detail label="Last updated">{formatDay(course.updatedAt)}</Detail>
      </dl>
    </DataCard>
  );
}

function PricingTab({ profile }: { profile: CourseProfile }) {
  const { course, stats } = profile;
  const can = useCan();
  const price = effectivePrice(course);
  const onSale = price < course.price;
  const perSale = Math.round((price * course.affiliateCommission) / 100);
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <DataCard title="Price" className="lg:col-span-2">
        <div className="flex flex-wrap items-end gap-3">
          <p className="tabular text-3xl font-semibold">{formatCurrency(price)}</p>
          {onSale ? (
            <>
              <p className="tabular pb-1 text-muted-foreground line-through">
                {formatCurrency(course.price)}
              </p>
              <span className="mb-1 rounded-full bg-success-soft px-2 py-0.5 text-xs font-semibold text-success">
                {Math.round((1 - price / course.price) * 100)}% off
              </span>
            </>
          ) : null}
        </div>
        <dl className="mt-5 grid grid-cols-1 gap-4 border-t border-border pt-4 sm:grid-cols-3">
          <Detail label="Regular price">{formatCurrency(course.price)}</Detail>
          <Detail label="Sale price">
            {course.salePrice !== null ? formatCurrency(course.salePrice) : "None"}
          </Detail>
          <Detail label="Installments">
            {course.installments ? `3 × ${formatCurrency(Math.ceil(price / 3))}` : "Pay in full"}
          </Detail>
        </dl>
        {can("courses.edit") ? (
          <Button asChild variant="outline" size="sm" className="mt-5">
            <Link to="/admin/courses/$id/edit" params={{ id: course.id }} hash="pricing">
              <Pencil className="size-4" />
              Change pricing
            </Link>
          </Button>
        ) : null}
      </DataCard>
      <div className="space-y-4">
        <DataCard title="Affiliate commission">
          <p className="tabular text-2xl font-semibold">{course.affiliateCommission}%</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {formatCurrency(perSale)} per referred sale
          </p>
          <p className="mt-3 text-xs text-muted-foreground">Set by a Super Admin.</p>
        </DataCard>
        <DataCard title="Revenue to date">
          <p className="tabular text-2xl font-semibold">{formatCurrency(stats.revenue)}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {formatNumber(profile.sales.orders)} paid enrollments
          </p>
        </DataCard>
      </div>
    </div>
  );
}

function StudentsTab({ profile }: { profile: CourseProfile }) {
  // One row per student (their latest enrollment on this course).
  const seen = new Set<string>();
  const students = profile.enrollments.filter(
    (r) => r.enrollment.status !== "cancelled" && !seen.has(r.student.id) && seen.add(r.student.id),
  );
  return (
    <DataCard
      title="Students"
      description={`${formatNumber(students.length)} ${students.length === 1 ? "student" : "students"} on this course`}
      padded={false}
    >
      {students.length === 0 ? (
        <EmptyState
          icon={<Users className="size-5" />}
          title="No students yet"
          description="Students appear here once they enroll."
        />
      ) : (
        <ul className="divide-y divide-border">
          {students.map(({ student, enrollment }) => (
            <li
              key={student.id}
              className="grid grid-cols-1 gap-3 px-5 py-3 sm:grid-cols-[minmax(0,1fr)_180px_auto] sm:items-center"
            >
              <div className="flex min-w-0 items-center gap-3">
                <StudentAvatar id={student.id} name={student.name} size="sm" />
                <div className="min-w-0">
                  <Link
                    to="/admin/students/$id"
                    params={{ id: student.id }}
                    className="block truncate text-sm font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
                  >
                    {student.name}
                  </Link>
                  <p className="truncate text-xs text-muted-foreground">
                    {student.id} · {student.email}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div
                  className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-valuenow={enrollment.progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${student.name} staff-recorded progress`}
                >
                  <div
                    className={cn(
                      "h-full rounded-full",
                      enrollment.status === "completed" ? "bg-success" : "bg-primary",
                    )}
                    style={{ width: `${enrollment.progress}%` }}
                  />
                </div>
                <span className="tabular w-9 text-right text-xs text-muted-foreground">
                  {enrollment.progress}%
                </span>
              </div>
              <StatusBadge status={student.status} />
            </li>
          ))}
        </ul>
      )}
    </DataCard>
  );
}

function EnrollmentsTab({ profile }: { profile: CourseProfile }) {
  return (
    <DataCard
      title="Enrollments"
      description="Every enrollment on this course, newest first"
      padded={false}
    >
      {profile.enrollments.length === 0 ? (
        <EmptyState icon={<GraduationCap className="size-5" />} title="No enrollments yet" />
      ) : (
        <div className="relative overflow-x-auto scrollbar-slim">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
                <th scope="col" className="px-5 py-3 text-left font-semibold">
                  Enrollment
                </th>
                <th scope="col" className="px-5 py-3 text-left font-semibold">
                  Student
                </th>
                <th scope="col" className="px-5 py-3 text-left font-semibold">
                  Intake
                </th>
                <th scope="col" className="px-5 py-3 text-right font-semibold">
                  Amount
                </th>
                <th scope="col" className="px-5 py-3 text-left font-semibold">
                  Status
                </th>
                <th scope="col" className="px-5 py-3 text-left font-semibold">
                  Enrolled
                </th>
              </tr>
            </thead>
            <tbody>
              {profile.enrollments.map(({ enrollment, student, amount }) => (
                <tr key={enrollment.id} className="border-b border-border/70 last:border-0">
                  <td className="px-5 py-3 font-mono text-xs">{enrollment.id}</td>
                  <td className="px-5 py-3">
                    <Link
                      to="/admin/students/$id"
                      params={{ id: student.id }}
                      className="font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
                    >
                      {student.name}
                    </Link>
                  </td>
                  <td className="px-5 py-3 text-muted-foreground">
                    {intakeLabel(enrollment.intake)}
                  </td>
                  <td className="tabular px-5 py-3 text-right">
                    {amount > 0 ? formatCurrency(amount) : "—"}
                  </td>
                  <td className="px-5 py-3">
                    <StatusBadge status={enrollment.status} />
                  </td>
                  <td className="whitespace-nowrap px-5 py-3 text-muted-foreground">
                    {formatDay(enrollment.enrolledAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </DataCard>
  );
}

function SalesTab({ profile }: { profile: CourseProfile }) {
  const { sales, stats } = profile;
  const hasSales = sales.months.some((m) => m.revenue > 0);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          label="Revenue"
          value={formatCurrency(stats.revenue, { compact: true })}
          icon={<Wallet className="size-4" />}
        />
        <Metric
          label="Paid orders"
          value={formatNumber(sales.orders)}
          icon={<TrendingUp className="size-4" />}
        />
        <Metric
          label="Average order"
          value={formatCurrency(sales.averageOrder, { compact: true })}
          icon={<BookOpen className="size-4" />}
        />
        <Metric
          label="Refunds"
          value={formatNumber(sales.refunds)}
          icon={<Archive className="size-4" />}
        />
      </div>
      <DataCard title="Revenue — last 6 months" description="Paid enrollments by month">
        {hasSales ? (
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={sales.months} margin={{ left: 0, right: 4, top: 8, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
              <XAxis dataKey="month" tickLine={false} axisLine={false} tick={axisStyle} />
              <YAxis
                tickLine={false}
                axisLine={false}
                tick={axisStyle}
                width={52}
                tickFormatter={(v: number) =>
                  new Intl.NumberFormat("en-US", { notation: "compact" }).format(v)
                }
              />
              <Tooltip
                contentStyle={tooltipStyle}
                cursor={{ fill: "var(--color-surface)" }}
                formatter={(value: number, name: string) =>
                  name === "Revenue" ? formatCurrency(value) : formatNumber(value)
                }
              />
              <Bar
                dataKey="revenue"
                name="Revenue"
                fill="var(--color-chart-1)"
                radius={[4, 4, 0, 0]}
                maxBarSize={40}
              />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <EmptyState
            className="py-10"
            icon={<TrendingUp className="size-5" />}
            title="No sales in the last 6 months"
          />
        )}
      </DataCard>
    </div>
  );
}

function AffiliatesTab({ profile }: { profile: CourseProfile }) {
  const { affiliates, course } = profile;
  return (
    <DataCard
      title="Affiliate performance"
      description={`Affiliates earn ${course.affiliateCommission}% on this course`}
      padded={false}
    >
      {affiliates.length === 0 ? (
        <EmptyState
          icon={<Megaphone className="size-5" />}
          title="No affiliate activity yet"
          description="Referral clicks and conversions for this course will show here."
        />
      ) : (
        <div className="relative overflow-x-auto scrollbar-slim">
          <table className="w-full min-w-[680px] text-sm">
            <thead>
              <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
                <th scope="col" className="px-5 py-3 text-left font-semibold">
                  Affiliate
                </th>
                <th scope="col" className="px-5 py-3 text-right font-semibold">
                  Clicks
                </th>
                <th scope="col" className="px-5 py-3 text-right font-semibold">
                  Sign-ups
                </th>
                <th scope="col" className="px-5 py-3 text-right font-semibold">
                  Conversions
                </th>
                <th scope="col" className="px-5 py-3 text-right font-semibold">
                  Conv. rate
                </th>
                <th scope="col" className="px-5 py-3 text-right font-semibold">
                  Revenue
                </th>
                <th scope="col" className="px-5 py-3 text-right font-semibold">
                  Commission
                </th>
              </tr>
            </thead>
            <tbody>
              {affiliates.map((a) => (
                <tr key={a.name} className="border-b border-border/70 last:border-0">
                  <td className="px-5 py-3 font-medium">{a.name}</td>
                  <td className="tabular px-5 py-3 text-right text-muted-foreground">
                    {formatNumber(a.clicks)}
                  </td>
                  <td className="tabular px-5 py-3 text-right text-muted-foreground">
                    {formatNumber(a.signups)}
                  </td>
                  <td className="tabular px-5 py-3 text-right font-medium">
                    {formatNumber(a.conversions)}
                  </td>
                  <td className="tabular px-5 py-3 text-right text-muted-foreground">
                    {a.clicks ? ((a.conversions / a.clicks) * 100).toFixed(1) : "0.0"}%
                  </td>
                  <td className="tabular px-5 py-3 text-right">
                    {formatCurrency(a.revenue, { compact: true })}
                  </td>
                  <td className="tabular px-5 py-3 text-right text-success">
                    {formatCurrency(a.commission, { compact: true })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </DataCard>
  );
}

const ACTIVITY_ICON: Record<CourseProfile["activity"][number]["kind"], ReactNode> = {
  created: <BookOpen className="size-4" />,
  published: <Rocket className="size-4" />,
  updated: <Pencil className="size-4" />,
  enrollment: <GraduationCap className="size-4" />,
  archived: <Archive className="size-4" />,
};

function ActivityTab({ profile }: { profile: CourseProfile }) {
  return (
    <DataCard title="Activity" description="Most recent first">
      <ol>
        {profile.activity.map((item, index) => (
          <li key={item.id} className="relative flex gap-3 pb-5 last:pb-0">
            {index < profile.activity.length - 1 ? (
              <span className="absolute bottom-0 left-4 top-9 w-px bg-border" aria-hidden="true" />
            ) : null}
            <span className="relative z-10 grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-primary">
              {ACTIVITY_ICON[item.kind]}
            </span>
            <div className="min-w-0 pt-1">
              <p className="text-sm">{item.text}</p>
              <p className="text-xs text-muted-foreground">
                {formatDay(item.at)} · {formatRelative(item.at)}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </DataCard>
  );
}

// --- Page ---------------------------------------------------------------------------

export function CourseProfilePage({
  id,
  tab,
  onTabChange,
}: {
  id: string;
  tab: CourseTab;
  onTabChange: (tab: CourseTab) => void;
}) {
  const navigate = useNavigate();
  const profile = useCourseProfile(id);
  useBreadcrumbLabel(id, profile.data?.course.title);
  const actions = useCourseActions({ onDeleted: () => void navigate({ to: "/admin/courses" }) });
  const can = useCan();

  if (profile.loading) {
    return (
      <PageContainer>
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-44 rounded-xl" />
          <Skeleton className="h-10 w-full max-w-2xl rounded-lg" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      </PageContainer>
    );
  }
  if (profile.error) {
    return (
      <PageContainer>
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <ErrorState onRetry={profile.refetch} />
        </div>
      </PageContainer>
    );
  }
  if (!profile.data) {
    return (
      <PageContainer>
        <CourseNotFound id={id} />
      </PageContainer>
    );
  }

  const data = profile.data;
  const { course, category, instructor, stats } = data;
  const target = {
    id: course.id,
    title: course.title,
    status: course.status,
    students: stats.students,
    enrollments: stats.totalEnrollments,
  };
  const price = effectivePrice(course);

  return (
    <PageContainer>
      <section className="mb-6 rounded-xl border border-border bg-card p-5 shadow-card sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start">
            <CourseThumb title={course.title} cover={course.cover} image={course.image} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{course.title}</h1>
                <CourseStatusBadge status={course.status} />
                {course.featured ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                    <Star className="size-3.5 fill-current" />
                    Featured
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 font-mono text-xs text-muted-foreground">{course.code}</p>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
                {category ? <CategoryBadge name={category.name} color={category.color} /> : null}
                <span>{instructor?.name ?? "No instructor"}</span>
                <span>
                  {course.level} · {course.deliveryMode} · {course.durationWeeks} wk
                </span>
                <span className="font-semibold text-foreground">{formatCurrency(price)}</span>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {can("courses.edit") ? (
              <Button asChild variant="outline" size="sm">
                <Link to="/admin/courses/$id/edit" params={{ id: course.id }}>
                  <Pencil className="size-4" />
                  Edit
                </Link>
              </Button>
            ) : null}
            {can("courses.edit") && course.status !== "active" ? (
              <Button size="sm" onClick={() => void actions.run("activate", target)}>
                <Rocket className="size-4" />
                Activate
              </Button>
            ) : null}
            {can("courses.create") ||
            can("courses.edit") ||
            can("courses.archive") ||
            can("courses.delete") ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    className="size-9"
                    aria-label="More actions"
                  >
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  {can("courses.create") ? (
                    <DropdownMenuItem onSelect={() => void actions.run("duplicate", target)}>
                      <Copy className="size-4" />
                      Duplicate
                    </DropdownMenuItem>
                  ) : null}
                  {can("courses.edit") && course.status === "active" ? (
                    <DropdownMenuItem onSelect={() => void actions.run("deactivate", target)}>
                      <EyeOff className="size-4" />
                      Deactivate
                    </DropdownMenuItem>
                  ) : null}
                  {can("courses.archive") && course.status !== "archived" ? (
                    <DropdownMenuItem onSelect={() => void actions.run("archive", target)}>
                      <Archive className="size-4" />
                      Archive
                    </DropdownMenuItem>
                  ) : null}
                  {can("courses.delete") ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onSelect={() => void actions.run("delete", target)}
                        className="text-destructive focus:text-destructive"
                      >
                        <Trash2 className="size-4" />
                        Delete
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        </div>
      </section>

      <div
        role="tablist"
        aria-label="Course sections"
        className="mb-5 flex gap-1 overflow-x-auto border-b border-border scrollbar-slim"
      >
        {COURSE_TABS.map((key) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              id={`tab-${key}`}
              aria-selected={active}
              aria-controls={`panel-${key}`}
              tabIndex={active ? 0 : -1}
              onClick={() => onTabChange(key)}
              onKeyDown={(event) => {
                const delta = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
                if (!delta) return;
                const index = COURSE_TABS.indexOf(key);
                const next =
                  COURSE_TABS[(index + delta + COURSE_TABS.length) % COURSE_TABS.length]!;
                onTabChange(next);
                document.getElementById(`tab-${next}`)?.focus();
              }}
              className={cn(
                "-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                active
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {COURSE_TAB_LABELS[key]}
              {key === "students" ? (
                <span className="ml-1.5 text-xs text-muted-foreground">{stats.students}</span>
              ) : null}
              {key === "enrollments" ? (
                <span className="ml-1.5 text-xs text-muted-foreground">
                  {stats.totalEnrollments}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "overview" ? <OverviewTab profile={data} /> : null}
        {tab === "information" ? <InformationTab profile={data} /> : null}
        {tab === "pricing" ? <PricingTab profile={data} /> : null}
        {tab === "students" ? <StudentsTab profile={data} /> : null}
        {tab === "enrollments" ? <EnrollmentsTab profile={data} /> : null}
        {tab === "sales" ? <SalesTab profile={data} /> : null}
        {tab === "affiliates" ? <AffiliatesTab profile={data} /> : null}
        {tab === "activity" ? <ActivityTab profile={data} /> : null}
      </div>

      {actions.dialogs}
    </PageContainer>
  );
}
