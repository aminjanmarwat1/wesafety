import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { CoursesListPage, type CoursesPageState } from "@/components/admin/courses/CoursesListPage";
import { COURSE_PAGE_SIZES } from "@/components/admin/courses/courseMeta";
import { previewScenario, type RawSearch } from "@/lib/adminSearch";
import type { CourseSortKey, CourseStatus } from "@/components/admin/courses/courseTypes";

interface CoursesSearch {
  q?: string | undefined;
  status?: CourseStatus | undefined;
  category?: string | undefined;
  instructor?: string | undefined;
  sort?: CourseSortKey | undefined;
  dir?: "asc" | "desc" | undefined;
  page?: number | undefined;
  size?: number | undefined;
  /** `?mock=empty` or `?mock=error` previews those states (design QA only). */
  mock?: "empty" | "error" | undefined;
}

const STATUSES: CourseStatus[] = ["active", "draft", "inactive", "archived"];
const SORTS: CourseSortKey[] = ["title", "price", "students", "enrollments", "updated"];
const DEFAULT_SORT: CourseSortKey = "updated";
const DEFAULT_SIZE = COURSE_PAGE_SIZES[0];
const defaultDir = (sort: CourseSortKey) => (sort === "title" ? "asc" : "desc");

export const Route = createFileRoute("/admin/_shell/courses/")({
  head: () => ({
    meta: [
      { title: "Courses — TST Partner Admin" },
      { name: "description", content: "Manage the course catalog, pricing and availability." },
    ],
  }),
  // Filters, sorting and paging live in the URL so a view can be bookmarked or shared.
  validateSearch: (search: RawSearch): CoursesSearch => {
    const { q, status, category, instructor, sort, dir, mock } = search;
    const page = Number(search["page"]);
    const size = Number(search["size"]);
    return {
      q: typeof q === "string" && q.trim() ? q : undefined,
      status: STATUSES.find((s) => s === status),
      category: typeof category === "string" && /^\d{1,10}$/.test(category) ? category : undefined,
      instructor:
        typeof instructor === "string" && /^\d{1,10}$/.test(instructor) ? instructor : undefined,
      sort: SORTS.find((key) => key === sort && key !== DEFAULT_SORT),
      dir: dir === "asc" || dir === "desc" ? dir : undefined,
      page: Number.isInteger(page) && page > 1 ? page : undefined,
      size:
        (COURSE_PAGE_SIZES as readonly number[]).includes(size) && size !== DEFAULT_SIZE
          ? size
          : undefined,
      mock: previewScenario(mock),
    };
  },
  component: CoursesRoute,
});

function toState(search: CoursesSearch): CoursesPageState {
  const sort = search.sort ?? DEFAULT_SORT;
  return {
    search: search.q ?? "",
    status: search.status ?? "all",
    categoryId: search.category ?? "all",
    instructorId: search.instructor ?? "all",
    sort,
    dir: search.dir ?? defaultDir(sort),
    page: search.page ?? 1,
    pageSize: search.size ?? DEFAULT_SIZE,
  };
}

function toSearch(state: CoursesPageState, mock: CoursesSearch["mock"]): CoursesSearch {
  return {
    mock,
    q: state.search.trim() || undefined,
    status: state.status === "all" ? undefined : state.status,
    category: state.categoryId === "all" ? undefined : state.categoryId,
    instructor: state.instructorId === "all" ? undefined : state.instructorId,
    sort: state.sort === DEFAULT_SORT ? undefined : state.sort,
    dir: state.dir === defaultDir(state.sort) ? undefined : state.dir,
    page: state.page > 1 ? state.page : undefined,
    size: state.pageSize === DEFAULT_SIZE ? undefined : state.pageSize,
  };
}

function CoursesRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  const handleChange = useCallback(
    (patch: Partial<CoursesPageState>) => {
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
    <CoursesListPage
      state={toState(search)}
      scenario={search.mock ?? "default"}
      onChange={handleChange}
      onReset={handleReset}
    />
  );
}
