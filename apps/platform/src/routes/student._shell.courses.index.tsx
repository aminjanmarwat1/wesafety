import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { MyCoursesPage } from "@/components/student/courses/MyCoursesPage";
import {
  EMPTY_COURSE_FILTERS,
  ENROLLMENT_STATES,
  type MyCoursesState,
} from "@/components/student/studentMeta";
import type { RawSearch } from "@/lib/adminSearch";
import type { CourseStatus } from "@/api/learner";

interface CoursesSearch {
  q?: string | undefined;
  status?: CourseStatus | undefined;
  category?: string | undefined;
  instructor?: string | undefined;
}

const text = (v: unknown) =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : undefined;

export const Route = createFileRoute("/student/_shell/courses/")({
  head: () => ({
    meta: [
      { title: "My Courses — TST Learner Portal" },
      { name: "description", content: "View and continue your enrolled courses." },
    ],
  }),
  // The tab, search and filters live in the URL so a view survives a refresh or can be shared.
  validateSearch: (search: RawSearch): CoursesSearch => ({
    q: text(search["q"]),
    status: ENROLLMENT_STATES.find((s) => s === search["status"]),
    // The learner's own categories — an unknown one simply matches nothing.
    category: text(search["category"]),
    instructor: text(search["instructor"]),
  }),
  component: MyCoursesRoute,
});

function toState(s: CoursesSearch): MyCoursesState {
  return {
    q: s.q ?? EMPTY_COURSE_FILTERS.q,
    status: s.status ?? "all",
    category: s.category ?? "all",
    instructor: s.instructor ?? "all",
  };
}

function MyCoursesRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<MyCoursesState>) =>
      void navigate({
        search: (prev) => {
          const next = { ...toState(prev), ...patch };
          return {
            q: next.q.trim() || undefined,
            status: next.status === "all" ? undefined : next.status,
            category: next.category === "all" ? undefined : next.category,
            instructor: next.instructor === "all" ? undefined : next.instructor,
          };
        },
        replace: true,
      }),
    [navigate],
  );
  return <MyCoursesPage state={toState(search)} onChange={onChange} />;
}
