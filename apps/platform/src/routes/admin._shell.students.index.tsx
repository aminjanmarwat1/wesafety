import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  StudentsListPage,
  type StudentsPageState,
} from "@/components/admin/students/StudentsListPage";
import { STUDENT_PAGE_SIZES } from "@/components/admin/students/studentMeta";
import { previewScenario, type RawSearch } from "@/lib/adminSearch";
import type { SortKey, StudentStatus } from "@/services/adminStudentsApi";

const STATUSES: StudentStatus[] = ["active", "inactive", "suspended", "pending"];

interface StudentsSearch {
  q?: string | undefined;
  status?: StudentStatus | undefined;
  group?: string | undefined;
  course?: string | undefined;
  sort?: SortKey | undefined;
  dir?: "asc" | "desc" | undefined;
  page?: number | undefined;
  size?: number | undefined;
  /** Development only: `?mock=empty` or `?mock=error` previews those states. */
  mock?: "empty" | "error" | undefined;
}

const SORTS: SortKey[] = ["name", "id", "courses", "status", "joined"];
const DEFAULT_SORT: SortKey = "joined";
const DEFAULT_DIR = "desc";
const DEFAULT_SIZE = STUDENT_PAGE_SIZES[0];

export const Route = createFileRoute("/admin/_shell/students/")({
  head: () => ({
    meta: [
      { title: "Students — TST Partner Admin" },
      { name: "description", content: "Manage learner profiles, enrollments and groups." },
    ],
  }),
  // Filters, sorting and paging live in the URL so a view can be bookmarked or shared.
  validateSearch: (search: RawSearch): StudentsSearch => {
    const { q, status, group, course, sort, dir, mock } = search;
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    return {
      q: typeof q === "string" && q.trim() ? q : undefined,
      status: STATUSES.find((s) => s === status),
      group: typeof group === "string" && /^(none|GRP-\d+)$/.test(group) ? group : undefined,
      // Course codes come from the database (the API ignores unknown ones).
      course: typeof course === "string" && /^[a-z0-9-]{1,40}$/.test(course) ? course : undefined,
      sort: SORTS.find((key) => key === sort && key !== DEFAULT_SORT),
      dir: dir === "asc" || dir === "desc" ? dir : undefined,
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size:
        (STUDENT_PAGE_SIZES as readonly number[]).includes(size) && size !== DEFAULT_SIZE
          ? size
          : undefined,
      mock: previewScenario(mock),
    };
  },
  component: StudentsRoute,
});

function toState(search: StudentsSearch): StudentsPageState {
  const sort = search.sort ?? DEFAULT_SORT;
  return {
    search: search.q ?? "",
    status: search.status ?? "all",
    groupId: search.group ?? "all",
    courseId: search.course ?? "all",
    sort,
    dir: search.dir ?? (sort === DEFAULT_SORT ? DEFAULT_DIR : "asc"),
    page: search.page ?? 1,
    pageSize: search.size ?? DEFAULT_SIZE,
  };
}

function toSearch(state: StudentsPageState, mock: StudentsSearch["mock"]): StudentsSearch {
  const sort = state.sort === DEFAULT_SORT ? undefined : state.sort;
  const defaultDir = state.sort === DEFAULT_SORT ? DEFAULT_DIR : "asc";
  return {
    mock,
    q: state.search.trim() || undefined,
    status: state.status === "all" ? undefined : state.status,
    group: state.groupId === "all" ? undefined : state.groupId,
    course: state.courseId === "all" ? undefined : state.courseId,
    sort,
    dir: state.dir === defaultDir ? undefined : state.dir,
    page: state.page > 1 ? state.page : undefined,
    size: state.pageSize === DEFAULT_SIZE ? undefined : state.pageSize,
  };
}

function StudentsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  const handleChange = useCallback(
    (patch: Partial<StudentsPageState>) => {
      navigate({
        search: (prev) => {
          const current = toState(prev);
          // Anything that changes which rows are listed starts again at page 1.
          const page = "page" in patch ? (patch.page ?? 1) : 1;
          return toSearch({ ...current, ...patch, page }, prev.mock);
        },
        replace: true,
      });
    },
    [navigate],
  );

  const handleReset = useCallback(() => {
    navigate({ search: (prev) => ({ mock: prev.mock, size: prev.size }), replace: true });
  }, [navigate]);

  return (
    <StudentsListPage
      state={toState(search)}
      scenario={search.mock ?? "default"}
      onChange={handleChange}
      onReset={handleReset}
    />
  );
}
