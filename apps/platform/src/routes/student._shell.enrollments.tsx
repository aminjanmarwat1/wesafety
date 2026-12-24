import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { StudentEnrollmentsPage } from "@/components/student/enrollments/StudentEnrollmentsPage";
import {
  EMPTY_ENROLLMENT_FILTERS,
  ENROLLMENT_STATUSES,
  type EnrollmentsState,
} from "@/components/student/studentMeta";
import type { RawSearch } from "@/lib/adminSearch";
import { parseDateRangeSearch, type DateRangePreset } from "@/lib/dateRange";
import type { EnrollmentStatus } from "@/api/learner";

interface EnrollmentsSearch {
  q?: string | undefined;
  status?: EnrollmentStatus | undefined;
  course?: string | undefined;
  date?: Exclude<DateRangePreset, "all"> | undefined;
  from?: string | undefined;
  to?: string | undefined;
  /** Enrollment open in the details drawer. */
  enrollment?: string | undefined;
}

const text = (v: unknown) =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : undefined;

export const Route = createFileRoute("/student/_shell/enrollments")({
  head: () => ({
    meta: [
      { title: "My Enrollments — TST Learner Portal" },
      { name: "description", content: "View all your course enrollments." },
    ],
  }),
  // Filters and the open enrollment live in the URL so a view can be bookmarked or shared.
  validateSearch: (search: RawSearch): EnrollmentsSearch => {
    const enrollment = search["enrollment"];
    return {
      q: text(search["q"]),
      status: ENROLLMENT_STATUSES.find((s) => s === search["status"]),
      course: text(search["course"]),
      ...parseDateRangeSearch(search),
      enrollment:
        typeof enrollment === "string" && /^ENR-[A-Z0-9-]{1,20}$/i.test(enrollment)
          ? enrollment
          : undefined,
    };
  },
  component: EnrollmentsRoute,
});

function toState(s: EnrollmentsSearch): EnrollmentsState {
  return {
    q: s.q ?? EMPTY_ENROLLMENT_FILTERS.q,
    status: s.status ?? "all",
    course: s.course ?? "all",
    date: { preset: s.date ?? "all", from: s.from, to: s.to },
  };
}

function EnrollmentsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<EnrollmentsState>) =>
      void navigate({
        search: (prev) => {
          const next = { ...toState(prev), ...patch };
          const custom = next.date.preset === "custom";
          return {
            enrollment: prev.enrollment,
            q: next.q.trim() || undefined,
            status: next.status === "all" ? undefined : next.status,
            course: next.course === "all" ? undefined : next.course,
            date: next.date.preset === "all" ? undefined : next.date.preset,
            from: custom ? next.date.from : undefined,
            to: custom ? next.date.to : undefined,
          };
        },
        replace: true,
      }),
    [navigate],
  );
  const onSelect = useCallback(
    (id: string | null) =>
      void navigate({
        search: (prev) => ({ ...prev, enrollment: id ?? undefined }),
        replace: true,
      }),
    [navigate],
  );
  return (
    <StudentEnrollmentsPage
      state={toState(search)}
      selectedId={search.enrollment ?? null}
      onChange={onChange}
      onSelect={onSelect}
    />
  );
}
