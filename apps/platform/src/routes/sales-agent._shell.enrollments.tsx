import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ENROLLMENT_STAGES } from "@/components/sales-agent/enrollments/enrollmentMeta";
import { EnrollmentsPage } from "@/components/sales-agent/enrollments/EnrollmentsPage";
import type { RawSearch } from "@/lib/adminSearch";
import { parseDateRangeSearch, type DateRangePreset } from "@/lib/dateRange";
import { type EnrollmentStage, type EnrollmentsQuery } from "@/api/sales";

interface EnrollmentsSearch {
  q?: string | undefined;
  course?: string | undefined;
  status?: EnrollmentStage | undefined;
  date?: Exclude<DateRangePreset, "all"> | undefined;
  from?: string | undefined;
  to?: string | undefined;
  page?: number | undefined;
  size?: 50 | 100 | undefined;
  /** Enrollment open in the details drawer. */
  enrollment?: string | undefined;
}

export const Route = createFileRoute("/sales-agent/_shell/enrollments")({
  head: () => ({
    meta: [
      { title: "Enrollments — TST Sales Agent Portal" },
      { name: "description", content: "Track customer course enrollments and learning status." },
    ],
  }),
  // Filters and the open enrollment live in the URL so a view can be bookmarked or shared.
  validateSearch: (search: RawSearch): EnrollmentsSearch => {
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    const q = search["q"];
    const enrollment = search["enrollment"];
    return {
      q: typeof q === "string" && q.trim() ? q.trim().slice(0, 80) : undefined,
      course:
        typeof search["course"] === "string" && search["course"].trim()
          ? search["course"].trim().slice(0, 200)
          : undefined,
      status: ENROLLMENT_STAGES.find((s) => s === search["status"]),
      ...parseDateRangeSearch(search),
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size: size === 50 || size === 100 ? size : undefined,
      enrollment:
        typeof enrollment === "string" && /^ENR-\d+$/.test(enrollment) ? enrollment : undefined,
    };
  },
  component: EnrollmentsRoute,
});

function toState(s: EnrollmentsSearch): EnrollmentsQuery {
  return {
    q: s.q ?? "",
    course: s.course ?? "all",
    status: s.status ?? "all",
    date: { preset: s.date ?? "all", from: s.from, to: s.to },
    page: s.page ?? 1,
    pageSize: s.size ?? 20,
  };
}

function EnrollmentsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<EnrollmentsQuery>) =>
      void navigate({
        search: (prev) => {
          const next = {
            ...toState(prev),
            ...patch,
            page: "page" in patch ? (patch.page ?? 1) : 1,
          };
          const custom = next.date.preset === "custom";
          return {
            enrollment: prev.enrollment,
            q: next.q.trim() || undefined,
            course: next.course === "all" ? undefined : next.course,
            status: next.status === "all" ? undefined : next.status,
            date: next.date.preset === "all" ? undefined : next.date.preset,
            from: custom ? next.date.from : undefined,
            to: custom ? next.date.to : undefined,
            page: next.page > 1 ? next.page : undefined,
            size: next.pageSize === 50 || next.pageSize === 100 ? next.pageSize : undefined,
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
    <EnrollmentsPage
      state={toState(search)}
      selectedId={search.enrollment ?? null}
      onChange={onChange}
      onSelect={onSelect}
    />
  );
}
