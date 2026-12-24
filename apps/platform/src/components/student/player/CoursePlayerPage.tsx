import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Award,
  BookOpen,
  ExternalLink,
  Hourglass,
  ListChecks,
  Loader2,
  Lock,
  MonitorPlay,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { errorMessage } from "@/api/client";
import type { CoursePlayer } from "@/api/learner";
import { useCoursePlayer, useLaunchCourse } from "@/hooks/useStudentPortal";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { CourseCover } from "../dashboard/CourseCover";
import { STATUS } from "../studentMeta";

/**
 * The learner's course page. Learning — lessons, progress, completion — happens in the external
 * LMS; this page shows the enrollment, whether the LMS is ready, Start Course, and the course
 * outline from TST's catalogue.
 */

const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : "—");

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

const hoursLabel = (h: number) => (h ? `${h} h` : "Self-paced");

function CourseHeader({ p }: { p: CoursePlayer }) {
  const c = p.course;
  const s = STATUS[c.status];
  const meta = [c.instructor, c.awardingBody, c.hours ? `${c.hours} h` : null].filter(Boolean);
  return (
    <header className="mb-6">
      <Link
        to="/student/courses"
        className="inline-flex items-center gap-1.5 rounded text-xs font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30"
      >
        <ArrowLeft className="size-3.5" />
        My Courses
      </Link>
      <div className="mt-3 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <CourseCover
            course={c}
            size="sm"
            className="hidden size-16 shrink-0 rounded-xl sm:block [&_span:first-child]:hidden"
          />
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-[-0.02em] sm:text-2xl">{c.title}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{meta.join(" · ")}</p>
          </div>
        </div>
        <ToneBadge tone={s.tone} label={s.label} />
      </div>
    </header>
  );
}

/** Locked / completed states of the TST enrollment. */
function AccessBanner({ p }: { p: CoursePlayer }) {
  const c = p.course;
  if (c.access === "locked")
    return (
      <div
        role="note"
        className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warning-soft/50 p-4"
      >
        <Lock className="mt-0.5 size-5 shrink-0 text-warning" />
        <div>
          <p className="font-semibold">This course isn't open</p>
          <p className="mt-0.5 text-sm text-muted-foreground">{c.accessNote}</p>
        </div>
      </div>
    );
  if (c.status === "completed")
    return (
      <div className="flex flex-col gap-3 rounded-xl border border-success/25 bg-success-soft/60 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-card text-success">
            <Award className="size-5" />
          </span>
          <div>
            <p className="font-semibold text-success">Course Completed</p>
            <p className="text-xs text-muted-foreground">
              Completed{c.completedAt ? ` on ${longDate(c.completedAt)}` : ""}.{" "}
              {c.certificate.offered
                ? "Certificates are issued through the LMS, which can't confirm them here yet."
                : "This course doesn't carry a certificate."}
            </p>
          </div>
        </div>
        {c.certificate.offered ? (
          <Button asChild className="shrink-0">
            <Link to="/student/certificates">View Certificates</Link>
          </Button>
        ) : null}
      </div>
    );
  return null;
}

/** Start Course — the external LMS. */
function LearnCard({ p }: { p: CoursePlayer }) {
  const c = p.course;
  const launch = useLaunchCourse(c.id);
  const ready = c.lms.state === "ready";

  async function start() {
    try {
      await launch.mutateAsync();
    } catch (e) {
      toast.error(errorMessage(e, "We couldn't open the course. Try again in a moment."));
    }
  }

  return (
    <section
      aria-labelledby="learn-title"
      className="rounded-xl border border-border bg-card p-5 sm:p-6"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
            {c.lms.state === "setting_up" ? (
              <Hourglass className="size-5" />
            ) : (
              <MonitorPlay className="size-5" />
            )}
          </span>
          <div>
            <h2 id="learn-title" className="text-[15px] font-semibold">
              {ready
                ? "Your course is ready"
                : c.lms.state === "no_url"
                  ? "Your access is ready"
                  : c.lms.state === "setting_up"
                    ? "Setting up your course access"
                    : c.lms.state === "locked"
                      ? "Not open yet"
                      : "Online access isn't set up yet"}
            </h2>
            <p className="mt-0.5 max-w-xl text-sm text-muted-foreground">
              {ready
                ? "Lessons, materials, assessments and your learning progress are in the TST online learning system. It opens in a new tab."
                : (c.lms.note ?? c.accessNote ?? "This course can't be opened right now.")}
            </p>
          </div>
        </div>
        {ready ? (
          <Button onClick={() => void start()} disabled={launch.isPending} className="shrink-0">
            {launch.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <ExternalLink className="size-4" />
            )}
            {c.status === "completed" ? "Open Course" : "Start Course"}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

function CourseInfo({ p }: { p: CoursePlayer }) {
  const c = p.course;
  const rows: [string, string][] = [
    ["Instructor", c.instructor ?? "To be confirmed"],
    ["Awarding body", c.awardingBody],
    ["Category", c.category],
    ["Duration", c.hours ? `${c.hours} hours` : "—"],
    ["Level", cap(p.about.level)],
    ["Delivery", cap(p.about.deliveryMode)],
    ["Language", p.about.language],
    ["Enrolled", longDate(c.enrolledAt)],
    ["Certificate", c.certificate.offered ? "Issued through the LMS" : "Not offered"],
  ];
  return (
    <section aria-labelledby="info-title" className="rounded-xl border border-border bg-card p-5">
      <h2 id="info-title" className="mb-3 text-[15px] font-semibold">
        About this course
      </h2>
      {p.about.description ? (
        <p className="mb-3 text-sm text-muted-foreground">{p.about.description}</p>
      ) : null}
      <dl className="space-y-2.5 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[100px_minmax(0,1fr)] gap-3">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="text-right font-medium break-words">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The catalogue outline — what the course covers (no progress here). */
function Outline({ p }: { p: CoursePlayer }) {
  if (!p.outline.length)
    return (
      <div className="rounded-xl border border-border bg-card py-10">
        <EmptyState
          icon={<BookOpen className="size-5" />}
          title="No course outline yet"
          description="The full course content is in the online learning system."
        />
      </div>
    );
  return (
    <section aria-labelledby="outline-title" className="rounded-xl border border-border bg-card">
      <div className="border-b border-border px-5 py-4">
        <h2 id="outline-title" className="text-[15px] font-semibold">
          Course outline
        </h2>
        <p className="text-xs text-muted-foreground">
          What this course covers. Lessons and your progress are in the online learning system.
        </p>
      </div>
      <ol className="divide-y divide-border">
        {p.outline.map((m) => (
          <li key={m.no} className="flex items-center gap-3 px-5 py-3">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold">
              {m.no}
            </span>
            <span className="min-w-0 flex-1 text-sm font-medium">{m.title}</span>
            <span className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
              {m.topics ? (
                <span className="hidden items-center gap-1 sm:flex">
                  <ListChecks className="size-3.5" />
                  {m.topics} topics
                </span>
              ) : null}
              {hoursLabel(m.hours)}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function PlayerSkeleton() {
  return (
    <div aria-busy="true">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="mt-4 h-8 w-80 max-w-full" />
      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-80 rounded-xl" />
      </div>
    </div>
  );
}

export function CoursePlayerPage({ courseId }: { courseId: string }) {
  const q = useCoursePlayer(courseId);
  const p = q.data;
  const shell = "mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-8 lg:px-8 lg:py-8";

  if (q.error)
    return (
      <div className={shell}>
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load this course"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      </div>
    );
  if (q.loading)
    return (
      <div className={shell}>
        <PlayerSkeleton />
      </div>
    );
  if (!p)
    return (
      <div className={shell}>
        <div className="rounded-xl border border-border bg-card py-10">
          <EmptyState
            title="Course not found"
            description="This course isn't in your enrollments. It may have been moved or the link is wrong."
            action={
              <Button asChild variant="outline">
                <Link to="/student/courses">Back to My Courses</Link>
              </Button>
            }
          />
        </div>
      </div>
    );

  return (
    <div className={shell}>
      <CourseHeader p={p} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          <AccessBanner p={p} />
          {p.course.access === "locked" ? null : <LearnCard p={p} />}
          <Outline p={p} />
        </div>
        <div className="min-w-0 space-y-6">
          <CourseInfo p={p} />
        </div>
      </div>
    </div>
  );
}
