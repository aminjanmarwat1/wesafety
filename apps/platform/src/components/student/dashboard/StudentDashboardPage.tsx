import type { ReactNode } from "react";
import {
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  CircleDollarSign,
  Clock,
  ExternalLink,
  Gift,
  GraduationCap,
  Hourglass,
  KeyRound,
  ListChecks,
  Loader2,
  MonitorPlay,
  PauseCircle,
  PlayCircle,
  ReceiptText,
  RotateCcw,
  Star,
  UserRound,
  UserPlus,
  XCircle,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { errorMessage } from "@/api/client";
import { useMyLoyalty } from "@/hooks/useLoyalty";
import { useLaunchCourse, useStudentDashboard } from "@/hooks/useStudentPortal";
import { formatNumber, initials } from "@/lib/format";
import { getStudentSession } from "@/lib/studentAuth";
import { cn } from "@/lib/utils";
import type { StudentActivityKind, StudentCourse, StudentDashboard } from "@/api/learner";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { ago, LMS_STATE, lmsLine, shortDate, soon, STATUS } from "../studentMeta";
import { CourseCover } from "./CourseCover";

const ACTIVITY: Record<StudentActivityKind, { icon: typeof BookOpen; tone: string }> = {
  progress: { icon: ListChecks, tone: "bg-primary-soft text-primary" },
  enrolled: { icon: UserPlus, tone: "bg-primary-soft text-primary" },
  activated: { icon: PlayCircle, tone: "bg-primary-soft text-primary" },
  suspended: { icon: PauseCircle, tone: "bg-warning-soft text-warning" },
  cancelled: { icon: XCircle, tone: "bg-destructive/10 text-destructive" },
  certificate: { icon: Award, tone: "bg-success-soft text-success" },
  order: { icon: ReceiptText, tone: "bg-muted text-muted-foreground" },
  payment: { icon: CircleDollarSign, tone: "bg-success-soft text-success" },
  refund: { icon: RotateCcw, tone: "bg-muted text-muted-foreground" },
  loyalty: { icon: Star, tone: "bg-warning-soft text-warning" },
  account: { icon: KeyRound, tone: "bg-muted text-muted-foreground" },
  profile: { icon: UserRound, tone: "bg-muted text-muted-foreground" },
};

function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function Panel({
  id,
  title,
  description,
  action,
  children,
  className,
}: {
  id: string;
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-labelledby={id}
      className={cn("flex min-w-0 flex-col rounded-xl border border-border bg-card p-5", className)}
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={id} className="text-[15px] font-semibold">
            {title}
          </h2>
          {description ? (
            <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {action}
      </div>
      <div className="flex-1">{children}</div>
    </section>
  );
}

/** Start Course in the external LMS (the link comes from the server). */
function StartButton({ course, className }: { course: StudentCourse; className?: string }) {
  const launch = useLaunchCourse(course.id);
  return (
    <Button
      className={className}
      disabled={launch.isPending}
      onClick={() =>
        void launch
          .mutateAsync()
          .catch((e: unknown) =>
            toast.error(errorMessage(e, "We couldn't open the course. Try again in a moment.")),
          )
      }
    >
      {launch.isPending ? (
        <Loader2 className="size-4 animate-spin" />
      ) : (
        <ExternalLink className="size-4" />
      )}
      Start Course
    </Button>
  );
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

function ContinueLearning({ course }: { course: StudentCourse }) {
  const locked = course.access === "locked";
  const ready = course.lms.state === "ready";
  const lms = LMS_STATE[course.lms.state];
  return (
    <section
      aria-labelledby="continue-title"
      className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card sm:flex-row xl:col-span-2"
    >
      <CourseCover course={course} size="lg" className="h-40 shrink-0 sm:h-auto sm:w-56" />
      <div className="flex min-w-0 flex-1 flex-col p-5 sm:p-6">
        <p
          id="continue-title"
          className="text-[11px] font-medium uppercase tracking-[0.06em] text-primary"
        >
          {locked ? "Your next course" : "Continue learning"}
        </p>
        <h2 className="mt-1.5 text-xl font-semibold tracking-[-0.01em]">{course.title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {[course.instructor, course.awardingBody].filter(Boolean).join(" · ")}
        </p>

        <div className="mt-4">
          <ToneBadge tone={lms.tone} label={lms.label} />
        </div>
        <p className="mt-3 max-w-xl text-sm text-muted-foreground">
          {locked
            ? (course.accessNote ?? "Not open yet")
            : ready
              ? "Your lessons, materials and progress are in the TST online learning system."
              : (course.lms.note ?? "")}
        </p>

        <dl className="mt-5 grid grid-cols-3 gap-3 border-y border-border/70 py-3.5 text-center">
          {[
            ["Duration", course.hours ? `${course.hours} h` : "—"],
            ["Enrolled", shortDate(course.enrolledAt)],
            ["On completion", course.certificate.offered ? "Certificate" : "—"],
          ].map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="truncate text-[11px] text-muted-foreground">{k}</dt>
              <dd className="tabular mt-0.5 truncate text-sm font-semibold">{v}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-auto flex flex-wrap items-center justify-end gap-3 pt-5">
          <Button variant={ready ? "outline" : "default"} asChild>
            <Link to="/student/courses/$courseId" params={{ courseId: course.id }}>
              View Course
              <ArrowRight className="size-4" />
            </Link>
          </Button>
          {ready ? <StartButton course={course} /> : null}
        </div>
      </div>
    </section>
  );
}

/** Where the learner's active courses stand in the external LMS. */
function OnlineLearning({ d }: { d: StudentDashboard }) {
  const a = d.access;
  const rows = [
    { label: "Ready to start", value: a.ready, icon: MonitorPlay, tone: "text-success" },
    { label: "Setting up access", value: a.settingUp, icon: Hourglass, tone: "text-warning" },
    { label: "Not set up yet", value: a.unavailable, icon: Clock, tone: "text-muted-foreground" },
  ];
  return (
    <Panel
      id="online-title"
      title="Online Learning"
      description="Lessons and progress are in the TST online learning system."
    >
      {a.active === 0 ? (
        <EmptyState
          icon={<MonitorPlay className="size-5" />}
          title="No active courses"
          description="When a course is active, you start it from here."
        />
      ) : (
        <dl className="space-y-3 text-sm">
          {rows.map((r) => (
            <div key={r.label} className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-2 text-muted-foreground">
                <r.icon className={cn("size-4", r.tone)} />
                {r.label}
              </dt>
              <dd className="tabular font-semibold">
                {r.value} course{r.value === 1 ? "" : "s"}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </Panel>
  );
}

function CourseCard({ course }: { course: StudentCourse }) {
  const s = STATUS[course.status];
  return (
    <article className="group flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card transition-shadow duration-150 hover:shadow-card">
      <CourseCover course={course} size="sm" className="h-24" />
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="line-clamp-2 text-sm font-semibold leading-snug">{course.title}</h3>
        </div>
        <div className="mt-2">
          <ToneBadge tone={s.tone} label={s.label} />
        </div>
        <div className="mt-auto pt-4">
          <p className="text-xs text-muted-foreground">
            {course.status === "pending" && course.startsAt
              ? `Starts ${shortDate(course.startsAt)}`
              : course.status === "completed"
                ? "Completed"
                : lmsLine(course)}
          </p>
          <Button
            variant={course.lms.state === "ready" ? "default" : "outline"}
            size="sm"
            className="mt-3 h-8 w-full"
            asChild
          >
            <Link to="/student/courses/$courseId" params={{ courseId: course.id }}>
              {course.status === "completed"
                ? "Review course"
                : course.lms.state === "ready"
                  ? "Start course"
                  : "View course"}
            </Link>
          </Button>
        </div>
      </div>
    </article>
  );
}

function RecentActivity({ d }: { d: StudentDashboard }) {
  return (
    <Panel id="activity-title" title="Recent Activity" description="What you've done lately.">
      {d.activity.length === 0 ? (
        <EmptyState
          icon={<Clock className="size-5" />}
          title="No recent activity"
          description="Your enrollments and payments will show up here."
        />
      ) : (
        <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[15px] before:top-2 before:w-px before:bg-border">
          {d.activity.map((a) => {
            const k = ACTIVITY[a.kind] ?? ACTIVITY.account;
            return (
              <li key={a.id} className="relative flex gap-3">
                <span
                  className={cn(
                    "relative grid size-8 shrink-0 place-items-center rounded-full border-2 border-card",
                    k.tone,
                  )}
                >
                  <k.icon className="size-3.5" />
                </span>
                <div className="min-w-0 pt-0.5">
                  <p className="text-sm font-medium">{a.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{a.detail}</p>
                  <p className="mt-0.5 text-[11px] text-subtle-foreground">{ago(a.at)}</p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}

const QUICK: {
  label: string;
  hint: string;
  icon: typeof BookOpen;
  to?: "/student/courses" | "/student/certificates" | "/student/orders" | "/student/referrals";
}[] = [
  { label: "My Courses", hint: "All your enrollments", icon: BookOpen, to: "/student/courses" },
  { label: "Certificates", hint: "Issued and awaiting", icon: Award, to: "/student/certificates" },
  { label: "Orders", hint: "Your orders and payments", icon: ReceiptText, to: "/student/orders" },
  {
    label: "Referrals",
    hint: "How you joined, become a partner",
    icon: Gift,
    to: "/student/referrals",
  },
];

const quickRow =
  "group flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left outline-none transition-colors duration-150 hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring/30";

function QuickActions() {
  return (
    <Panel id="quick-title" title="Quick Actions">
      <ul className="-mx-2 divide-y divide-border/60">
        {QUICK.map((q) => {
          const body = (
            <>
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-primary [&_svg]:size-4">
                <q.icon />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{q.label}</span>
                <span className="block truncate text-xs text-muted-foreground">{q.hint}</span>
              </span>
              <ArrowRight className="size-4 shrink-0 text-subtle-foreground transition-transform duration-150 group-hover:translate-x-0.5" />
            </>
          );
          return (
            <li key={q.label}>
              {q.to ? (
                <Link to={q.to} className={quickRow}>
                  {body}
                </Link>
              ) : (
                <button type="button" onClick={soon(q.label)} className={quickRow}>
                  {body}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <Link
        to="/student/loyalty"
        className="group mt-4 flex items-center gap-3 rounded-lg bg-warning-soft/60 px-3 py-2.5 text-xs outline-none transition-colors hover:bg-warning-soft focus-visible:ring-2 focus-visible:ring-ring/30"
      >
        <Star className="size-4 shrink-0 text-warning" />
        <span className="flex-1">
          <LoyaltyLine />
        </span>
        <ArrowRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </Link>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

const ORDER: Record<StudentCourse["status"], number> = {
  active: 0,
  pending: 1,
  suspended: 2,
  completed: 3,
};

export function StudentDashboardPage() {
  const q = useStudentDashboard();
  const loyalty = useMyLoyalty();
  const d = q.data;
  const session = getStudentSession();
  const name = d?.student.name ?? session?.name ?? "";
  const studentId = d?.student.studentId ?? session?.studentId ?? "";
  const first = name.split(" ")[0] ?? "";
  const now = new Date();
  const today = {
    weekday: now.toLocaleDateString("en-GB", { weekday: "long" }),
    date: now.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }),
  };
  // Courses you can take first, then the most recently completed.
  const myCourses = d
    ? [...d.courses]
        .sort(
          (a, b) =>
            ORDER[a.status] - ORDER[b.status] ||
            (b.completedAt ?? b.enrolledAt).localeCompare(a.completedAt ?? a.enrolledAt),
        )
        .slice(0, 4)
    : [];
  const count = (s: StudentCourse["status"]) =>
    d?.courses.filter((c) => c.status === s).length ?? 0;

  return (
    <PageContainer>
      <PageHeader
        title={d ? `${greeting()}, ${first}` : greeting()}
        description="Continue your learning journey."
        actions={
          <div className="flex items-center gap-3">
            <span className="order-last text-xs text-muted-foreground sm:order-none sm:text-right">
              <span className="block font-medium text-foreground">{today.weekday}</span>
              {today.date}
            </span>
            <span
              className="grid size-10 place-items-center rounded-full bg-primary-soft text-sm font-semibold text-primary"
              aria-label={name}
              title={d ? `${name} · ${studentId}` : undefined}
            >
              {d ? initials(name) : ""}
            </span>
          </div>
        }
      />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load your dashboard"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : !d ? (
        <div className="space-y-6" aria-busy="true">
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
            <Skeleton className="h-60 rounded-xl xl:col-span-2" />
            <Skeleton className="h-60 rounded-xl" />
          </div>
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      ) : (
        <div className="space-y-8">
          {d.featured ? (
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
              <ContinueLearning course={d.featured} />
              <OnlineLearning d={d} />
            </div>
          ) : null}

          <section
            aria-label="Learning summary"
            className="grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-3 sm:gap-x-8 lg:grid-cols-5"
          >
            <AdminKpiCard
              label="Enrolled Courses"
              value={formatNumber(d.kpis.enrolled)}
              hint="All time"
              icon={<BookOpen />}
            />
            <AdminKpiCard
              label="Active Courses"
              value={formatNumber(d.kpis.active)}
              hint={`${count("active")} open · ${count("pending")} pending${count("suspended") ? ` · ${count("suspended")} paused` : ""}`}
              icon={<PlayCircle />}
            />
            <AdminKpiCard
              label="Completed Courses"
              value={formatNumber(d.kpis.completed)}
              hint="Completed by TST"
              icon={<CheckCircle2 />}
            />
            <AdminKpiCard
              label="Certificates"
              value="Not available"
              hint="Issued through the LMS — not confirmed here yet"
              icon={<GraduationCap />}
            />
            <AdminKpiCard
              label="Loyalty Points"
              value={formatNumber(loyalty.data?.available ?? 0)}
              loading={loyalty.loading}
              error={loyalty.error}
              hint={
                loyalty.data
                  ? loyalty.data.tier === loyalty.data.nextTier
                    ? `${loyalty.data.tier} · top tier`
                    : `${loyalty.data.tier} · ${formatNumber(loyalty.data.toNextTier)} to ${loyalty.data.nextTier}`
                  : "Loyalty points"
              }
              icon={<Star />}
            />
          </section>

          <section aria-labelledby="courses-title">
            <div className="mb-3 flex items-end justify-between gap-3">
              <div>
                <h2 id="courses-title" className="text-[15px] font-semibold">
                  My Courses
                </h2>
                <p className="text-xs text-muted-foreground">Your current courses first.</p>
              </div>
              {d.kpis.enrolled ? (
                <Button variant="ghost" size="sm" className="h-8 text-primary" asChild>
                  <Link to="/student/courses">
                    View all {d.kpis.enrolled}
                    <ArrowRight className="size-3.5" />
                  </Link>
                </Button>
              ) : null}
            </div>
            {myCourses.length === 0 ? (
              <div className="rounded-xl border border-border bg-card py-8">
                <EmptyState
                  icon={<BookOpen className="size-5" />}
                  title="No courses enrolled yet"
                  description="When TST enrolls you in a course, it appears here."
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {myCourses.map((c) => (
                  <CourseCard key={c.id} course={c} />
                ))}
              </div>
            )}
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <RecentActivity d={d} />
            <QuickActions />
          </div>
        </div>
      )}
    </PageContainer>
  );
}

/** The learner's real points (GET /api/me/loyalty). */
function LoyaltyLine() {
  const q = useMyLoyalty();
  const l = q.data;
  if (q.error) return <span role="status">Loyalty points unavailable</span>;
  if (!l) return <span className="text-muted-foreground">Loyalty points</span>;
  return (
    <>
      <span className="font-semibold">{formatNumber(l.available)} points</span> ·{" "}
      {l.tier === l.nextTier
        ? `${l.tier} member`
        : `${formatNumber(l.toNextTier)} more to reach ${l.nextTier}`}
    </>
  );
}
