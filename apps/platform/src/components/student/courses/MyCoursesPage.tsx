import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { BookOpen, Clock, Compass, Search, SearchX, UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useStudentCourses, useStudentSettings } from "@/hooks/useStudentPortal";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CourseStatus, StudentCourse } from "@/api/learner";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { PageViewTabs } from "../../sales-agent/PageViewTabs";
import { CourseCover } from "../dashboard/CourseCover";
import { FilterSelect } from "../FilterSelect";
import {
  EMPTY_COURSE_FILTERS,
  ENROLLMENT_STATES,
  LMS_STATE,
  lmsLine,
  shortDate,
  STATUS,
  type MyCoursesState,
} from "../studentMeta";

const ORDER: Record<CourseStatus, number> = { active: 0, pending: 1, suspended: 2, completed: 3 };

/** Courses you can take first (newest on top), then pending, paused and finished. */
function byRelevance(a: StudentCourse, b: StudentCourse) {
  return (
    ORDER[a.status] - ORDER[b.status] ||
    (b.completedAt ?? b.enrolledAt).localeCompare(a.completedAt ?? a.enrolledAt)
  );
}

function matches(c: StudentCourse, q: string) {
  if (!q) return true;
  const needle = q.toLowerCase();
  return [c.title, c.code, c.instructor ?? "", c.category, c.awardingBody].some((f) =>
    f.toLowerCase().includes(needle),
  );
}

/** What the course card says about where the learner is. */
function whereLine(course: StudentCourse) {
  if (course.access === "locked")
    return course.status === "pending" && course.startsAt
      ? `Pending · starts ${shortDate(course.startsAt)}`
      : (course.accessNote ?? "Not open yet");
  if (course.status === "completed") return "Completed";
  return course.lms.note ?? "Lessons and progress are in the TST online learning system.";
}

function actionLabel(course: StudentCourse) {
  if (course.status === "completed") return "View Course";
  return course.lms.state === "ready" ? "Start Learning" : "View Course";
}

function CourseCard({ course }: { course: StudentCourse }) {
  const s = STATUS[course.status];
  const open = course.access === "open";
  return (
    <article
      aria-labelledby={`course-${course.id}`}
      className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card transition-shadow duration-150 hover:shadow-card"
    >
      <div className="relative">
        <CourseCover course={course} className="h-36" />
        <span className="absolute right-3 top-3">
          <ToneBadge tone={s.tone} label={s.label} />
        </span>
      </div>
      <div className="flex flex-1 flex-col p-5">
        <p className="truncate text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
          {course.category}
        </p>
        <h2
          id={`course-${course.id}`}
          className="mt-1 line-clamp-2 text-[15px] font-semibold leading-snug"
        >
          {course.title}
        </h2>
        {course.instructor ? (
          <p className="mt-1.5 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
            <UserRound className="size-3.5 shrink-0" />
            <span className="truncate">{course.instructor}</span>
          </p>
        ) : null}

        <div className="mt-auto pt-5">
          <ToneBadge
            tone={LMS_STATE[course.lms.state].tone}
            label={LMS_STATE[course.lms.state].label}
          />
          <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Clock className="size-3.5 shrink-0" />
            <span className="line-clamp-2">{whereLine(course)}</span>
          </p>
          <Button
            variant={open && course.lms.state === "ready" ? "default" : "outline"}
            className="mt-4 w-full"
            asChild
          >
            <Link to="/student/courses/$courseId" params={{ courseId: course.id }}>
              {actionLabel(course)}
            </Link>
          </Button>
        </div>
      </div>
    </article>
  );
}

/** Settings → Learning → Preferred course view: "Compact list". */
function CourseRow({ course }: { course: StudentCourse }) {
  const s = STATUS[course.status];
  const open = course.access === "open";
  return (
    <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:gap-4 sm:px-5">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <CourseCover course={course} size="xs" className="size-12 shrink-0 rounded-lg" />
        <div className="min-w-0">
          <h2 id={`course-${course.id}`} className="truncate text-sm font-semibold">
            {course.title}
          </h2>
          <p className="truncate text-xs text-muted-foreground">
            {[course.instructor, lmsLine(course), whereLine(course)].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-3 sm:w-auto">
        <ToneBadge tone={s.tone} label={s.label} />

        <Button
          variant={open && course.lms.state === "ready" ? "default" : "outline"}
          size="sm"
          className="ml-auto h-8 w-32"
          asChild
        >
          <Link to="/student/courses/$courseId" params={{ courseId: course.id }}>
            {actionLabel(course)}
          </Link>
        </Button>
      </div>
    </li>
  );
}

export function MyCoursesPage({
  state,
  onChange,
}: {
  state: MyCoursesState;
  onChange: (patch: Partial<MyCoursesState>) => void;
}) {
  const q = useStudentCourses();
  const courses = q.data;
  const view = useStudentSettings().data?.learning.courseView ?? "grid";

  // Search text is local so typing stays responsive; it reaches the URL after a pause.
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

  const instructors = useMemo(
    () =>
      [...new Set((courses ?? []).map((c) => c.instructor).filter((i): i is string => !!i))].sort(),
    [courses],
  );
  // The learner's own course categories (not a fixed list).
  const categories = useMemo(
    () => [...new Set((courses ?? []).map((c) => c.category))].sort(),
    [courses],
  );
  // An instructor from an old link who no longer teaches any of your courses counts as "all".
  const instructor = courses && !instructors.includes(state.instructor) ? "all" : state.instructor;

  const base = useMemo(
    () =>
      (courses ?? [])
        .filter(
          (c) =>
            matches(c, text.trim()) &&
            (state.category === "all" || c.category === state.category) &&
            (instructor === "all" || c.instructor === instructor),
        )
        .sort(byRelevance),
    [courses, text, state.category, instructor],
  );
  const shown = state.status === "all" ? base : base.filter((c) => c.status === state.status);
  const count = (s: CourseStatus) => base.filter((c) => c.status === s).length;

  const filtered =
    text.trim() !== "" ||
    state.status !== "all" ||
    state.category !== "all" ||
    instructor !== "all";
  const reset = () => {
    setText("");
    onChange(EMPTY_COURSE_FILTERS);
  };

  return (
    <PageContainer>
      <PageHeader title="My Courses" description="View and continue your enrolled courses." />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load your courses"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : courses && courses.length === 0 ? (
        <div className="rounded-xl border border-border bg-card py-8">
          <EmptyState
            icon={<BookOpen className="size-5" />}
            title="No courses enrolled yet"
            description="Your commercial course records appear here. The LMS course catalog is not connected yet."
            action={
              <Button disabled title="The LMS course catalog is not connected yet.">
                <Compass className="size-4" />
                Course catalog unavailable
              </Button>
            }
          />
        </div>
      ) : (
        <div className="space-y-5">
          <PageViewTabs
            label="Course status"
            value={state.status}
            onChange={(status) => onChange({ status })}
            className="max-w-full overflow-x-auto scrollbar-slim"
            tabs={[
              { value: "all", label: "All", count: courses ? base.length : undefined },
              ...ENROLLMENT_STATES.map((s) => ({
                value: s,
                label: STATUS[s].label,
                count: courses ? count(s) : undefined,
              })),
            ]}
          />

          <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
            <div className="relative w-full lg:max-w-80">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                aria-label="Search courses"
                placeholder="Search courses"
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="h-9 bg-card pl-9"
              />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
              <FilterSelect
                label="Status"
                value={state.status}
                all="All statuses"
                options={ENROLLMENT_STATES.map((s) => ({ value: s, label: STATUS[s].label }))}
                onChange={(v) => onChange({ status: v as MyCoursesState["status"] })}
                className="bg-card sm:w-36"
              />
              <FilterSelect
                label="Category"
                value={state.category}
                all="All categories"
                options={categories.map((c) => ({ value: c, label: c }))}
                onChange={(category) => onChange({ category })}
                className="bg-card sm:w-44"
              />
              <FilterSelect
                label="Instructor"
                value={instructor}
                all="All instructors"
                options={instructors.map((i) => ({ value: i, label: i }))}
                onChange={(v) => onChange({ instructor: v })}
                className="col-span-2 bg-card sm:col-span-1 sm:w-44"
              />
              {filtered ? (
                <Button variant="ghost" size="sm" className="h-9" onClick={reset}>
                  <X className="size-4" />
                  Reset
                </Button>
              ) : null}
            </div>
          </div>

          <p className="text-xs text-muted-foreground" aria-live="polite">
            {courses
              ? `${formatNumber(shown.length)} course${shown.length === 1 ? "" : "s"}${
                  filtered ? ` ${shown.length === 1 ? "matches" : "match"} your filters` : ""
                }`
              : "Loading your courses…"}
          </p>

          {!courses ? (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3" aria-busy="true">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-[380px] rounded-xl" />
              ))}
            </div>
          ) : shown.length === 0 ? (
            <div className="rounded-xl border border-border bg-card py-8">
              <EmptyState
                icon={<SearchX className="size-5" />}
                title="No courses found"
                description="No enrolled courses match your search or filters. The LMS course catalog is not connected yet."
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button variant="outline" size="sm" onClick={reset}>
                      Clear filters
                    </Button>
                    <Button size="sm" disabled title="The LMS course catalog is not connected yet.">
                      <Compass className="size-4" />
                      Course catalog unavailable
                    </Button>
                  </div>
                }
              />
            </div>
          ) : view === "list" ? (
            <ul className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border bg-card">
              {shown.map((c) => (
                <CourseRow key={c.id} course={c} />
              ))}
            </ul>
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {shown.map((c) => (
                <CourseCard key={c.id} course={c} />
              ))}
            </div>
          )}
        </div>
      )}
    </PageContainer>
  );
}
