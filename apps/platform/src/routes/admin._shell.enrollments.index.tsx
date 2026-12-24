import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  EnrollmentsListPage,
  type EnrollmentsPageState,
} from "@/components/admin/enrollments/EnrollmentsListPage";
import {
  ENROLLMENT_PAGE_SIZES,
  ENROLLMENT_STATUSES,
} from "@/components/admin/enrollments/enrollmentMeta";
import { previewScenario, type RawSearch } from "@/lib/adminSearch";
import { INTAKES } from "@/lib/intakes";
import type {
  EnrollmentSortKey,
  EnrollmentStatus,
} from "@/components/admin/enrollments/enrollmentTypes";

interface EnrollmentsSearch {
  q?: string | undefined;
  status?: EnrollmentStatus | undefined;
  /** Course database id. */
  course?: number | undefined;
  intake?: string | undefined;
  sort?: EnrollmentSortKey | undefined;
  dir?: "asc" | "desc" | undefined;
  page?: number | undefined;
  size?: number | undefined;
  /** Opens the Create enrollment dialog (used by Quick Actions). */
  create?: boolean | undefined;
  /** `?mock=empty` or `?mock=error` previews those states (design QA only). */
  mock?: "empty" | "error" | undefined;
}

const SORTS: EnrollmentSortKey[] = ["enrolled", "progress", "completed", "student"];
const DEFAULT_SIZE = ENROLLMENT_PAGE_SIZES[0];
const defaultDir = (sort: EnrollmentSortKey) => (sort === "student" ? "asc" : "desc");

export const Route = createFileRoute("/admin/_shell/enrollments/")({
  head: () => ({
    meta: [
      { title: "Enrollments — TST Partner Admin" },
      {
        name: "description",
        content: "Track who is studying what, their progress and completion.",
      },
    ],
  }),
  // Filters live in the URL so the sidebar can link to e.g. ?status=active.
  validateSearch: (search: RawSearch): EnrollmentsSearch => {
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    const q = search["q"];
    const course = search["course"];
    return {
      q: typeof q === "string" && q.trim() ? q : undefined,
      status: ENROLLMENT_STATUSES.find((s) => s === search["status"]),
      course: Number.isInteger(Number(course)) && Number(course) > 0 ? Number(course) : undefined,
      intake: INTAKES.find((i) => i.id === search["intake"])?.id,
      sort: SORTS.find((s) => s === search["sort"] && s !== "enrolled"),
      dir: search["dir"] === "asc" || search["dir"] === "desc" ? search["dir"] : undefined,
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size:
        (ENROLLMENT_PAGE_SIZES as readonly number[]).includes(size) && size !== DEFAULT_SIZE
          ? size
          : undefined,
      mock: previewScenario(search["mock"]),
      create:
        search["create"] === true || search["create"] === "true" || search["create"] === 1
          ? true
          : undefined,
    };
  },
  component: EnrollmentsRoute,
});

function toState(search: EnrollmentsSearch): EnrollmentsPageState {
  const sort = search.sort ?? "enrolled";
  return {
    search: search.q ?? "",
    status: search.status ?? "all",
    courseId: search.course ? String(search.course) : "all",
    intake: search.intake ?? "all",
    sort,
    dir: search.dir ?? defaultDir(sort),
    page: search.page ?? 1,
    pageSize: search.size ?? DEFAULT_SIZE,
  };
}

function toSearch(state: EnrollmentsPageState, mock: EnrollmentsSearch["mock"]): EnrollmentsSearch {
  return {
    mock,
    q: state.search.trim() || undefined,
    status: state.status === "all" ? undefined : state.status,
    course: state.courseId === "all" ? undefined : Number(state.courseId),
    intake: state.intake === "all" ? undefined : state.intake,
    sort: state.sort === "enrolled" ? undefined : state.sort,
    dir: state.dir === defaultDir(state.sort) ? undefined : state.dir,
    page: state.page > 1 ? state.page : undefined,
    size: state.pageSize === DEFAULT_SIZE ? undefined : state.pageSize,
  };
}

function EnrollmentsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  const handleChange = useCallback(
    (patch: Partial<EnrollmentsPageState>) => {
      navigate({
        search: (prev) => {
          const current = toState(prev);
          const page = "page" in patch ? (patch.page ?? 1) : 1;
          return toSearch({ ...current, ...patch, page }, prev.mock);
        },
        replace: true,
      });
    },
    [navigate],
  );

  // Reset first clears everything but the status, so a sidebar view (e.g. Active Enrollments)
  // stays on that view; when the status is the only filter left, Reset clears it too.
  const handleReset = useCallback(() => {
    navigate({
      search: (prev) => {
        const others = prev.q || prev.course || prev.intake;
        return { mock: prev.mock, size: prev.size, status: others ? prev.status : undefined };
      },
      replace: true,
    });
  }, [navigate]);

  const clearCreate = useCallback(() => {
    navigate({ search: (prev) => ({ ...prev, create: undefined }), replace: true });
  }, [navigate]);

  return (
    <EnrollmentsListPage
      state={toState(search)}
      scenario={search.mock ?? "default"}
      onChange={handleChange}
      onReset={handleReset}
      createRequested={Boolean(search.create)}
      onCreateOpened={clearCreate}
    />
  );
}
