import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Archive, BookOpen, FilePen, Plus, RotateCcw, Rocket, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { useCourseCategories, useCoursesList, useInstructors } from "@/hooks/useAdminCourses";
import { useCan } from "@/hooks/useCan";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { MockScenario } from "@/services/adminDashboardApi";
import type { CourseListQuery, CourseSortKey } from "./courseTypes";
import { AdminPagination } from "../common/AdminPagination";
import { AdminKpiCard } from "../dashboard/AdminKpiCard";
import { CoursesTable } from "./CoursesTable";
import { COURSE_PAGE_SIZES } from "./courseMeta";
import { useCourseActions } from "./useCourseActions";

export type CoursesPageState = CourseListQuery;

const SEARCH_DEBOUNCE_MS = 300;

export function CoursesListPage({
  state,
  scenario,
  onChange,
  onReset,
}: {
  state: CoursesPageState;
  scenario: MockScenario;
  onChange: (patch: Partial<CoursesPageState>) => void;
  onReset: () => void;
}) {
  const list = useCoursesList(state, scenario);
  const categories = useCourseCategories();
  const instructors = useInstructors();
  const actions = useCourseActions();
  const can = useCan();

  // Debounced search that never overwrites newer keystrokes.
  const [searchDraft, setSearchDraft] = useState(state.search);
  const pushedSearch = useRef(state.search);
  useEffect(() => {
    if (state.search !== pushedSearch.current) {
      pushedSearch.current = state.search;
      setSearchDraft(state.search);
    }
  }, [state.search]);
  useEffect(() => {
    if (searchDraft === pushedSearch.current) return;
    const timer = setTimeout(() => {
      pushedSearch.current = searchDraft;
      onChange({ search: searchDraft });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchDraft, onChange]);

  const data = list.data;
  const stats = data?.stats;
  const filtered =
    state.search !== "" ||
    state.status !== "all" ||
    state.categoryId !== "all" ||
    state.instructorId !== "all";

  function toggleSort(key: CourseSortKey) {
    onChange(
      state.sort === key
        ? { sort: key, dir: state.dir === "asc" ? "desc" : "asc" }
        : { sort: key, dir: key === "title" ? "asc" : "desc" },
    );
  }

  return (
    <PageContainer>
      <PageHeader
        title="Courses"
        description="Manage the course catalog, pricing and availability."
        actions={
          <>
            <Button asChild variant="outline" size="sm" className="h-9">
              <Link to="/admin/courses/categories">Categories</Link>
            </Button>
            <Button asChild variant="outline" size="sm" className="h-9">
              <Link to="/admin/lms">LMS mapping</Link>
            </Button>
            {can("courses.create") ? (
              <Button asChild size="sm" className="h-9">
                <Link to="/admin/courses/add">
                  <Plus className="size-4" />
                  Add course
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      {list.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load courses"
            description="Check your connection and try again."
            onRetry={list.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <AdminKpiCard
              label="Total Courses"
              value={formatNumber(stats?.total ?? 0)}
              hint={stats?.inactive ? `${formatNumber(stats.inactive)} inactive` : "In the catalog"}
              icon={<BookOpen className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Active"
              value={formatNumber(stats?.active ?? 0)}
              hint="Open for enrollment"
              icon={<Rocket className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Draft"
              value={formatNumber(stats?.draft ?? 0)}
              hint="Being prepared"
              icon={<FilePen className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Archived"
              value={formatNumber(stats?.archived ?? 0)}
              hint="Hidden, history kept"
              icon={<Archive className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-card xl:flex-row xl:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchDraft}
                onChange={(event) => setSearchDraft(event.target.value)}
                placeholder="Search title, code, category or instructor…"
                aria-label="Search courses"
                className="h-9 bg-surface pl-9 pr-9"
              />
              {searchDraft ? (
                <button
                  type="button"
                  onClick={() => setSearchDraft("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <X className="size-4" />
                </button>
              ) : null}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 xl:flex">
              <Select
                value={state.status}
                onValueChange={(status) =>
                  onChange({ status: status as CoursesPageState["status"] })
                }
              >
                <SelectTrigger className="h-9 text-xs xl:w-[140px]" aria-label="Status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="draft">Draft</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                  <SelectItem value="archived">Archived</SelectItem>
                </SelectContent>
              </Select>
              <Select
                value={state.categoryId}
                onValueChange={(categoryId) => onChange({ categoryId })}
              >
                <SelectTrigger className="h-9 text-xs xl:w-[190px]" aria-label="Category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All categories</SelectItem>
                  {categories.data?.map((category) => (
                    <SelectItem key={category.id} value={category.id}>
                      {category.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={state.instructorId}
                onValueChange={(instructorId) => onChange({ instructorId })}
              >
                <SelectTrigger className="h-9 text-xs xl:w-[190px]" aria-label="Instructor">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All instructors</SelectItem>
                  {instructors.data?.map((instructor) => (
                    <SelectItem key={instructor.id} value={instructor.id}>
                      {instructor.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {filtered || searchDraft ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-9 text-muted-foreground"
                onClick={onReset}
              >
                <RotateCcw className="size-3.5" />
                Reset
              </Button>
            ) : null}
          </div>

          <div
            className={cn("transition-opacity", list.refreshing && "opacity-60")}
            aria-busy={list.refreshing}
          >
            {list.loading ? (
              <div className="rounded-xl border border-border bg-card shadow-card">
                <LoadingState rows={8} />
              </div>
            ) : !data || data.items.length === 0 ? (
              <div className="rounded-xl border border-border bg-card shadow-card">
                <EmptyState
                  icon={<BookOpen className="size-5" />}
                  title={filtered ? "No courses match your filters" : "No courses yet"}
                  description={
                    filtered
                      ? "Try a different search, or clear some filters."
                      : "Add your first course to start building the catalog."
                  }
                  action={
                    filtered ? (
                      <Button variant="outline" size="sm" onClick={onReset}>
                        Clear filters
                      </Button>
                    ) : can("courses.create") ? (
                      <Button asChild size="sm">
                        <Link to="/admin/courses/add">Add course</Link>
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <CoursesTable
                rows={data.items}
                sort={state.sort}
                dir={state.dir}
                onSort={toggleSort}
                onAction={(action, row) => void actions.run(action, row)}
              />
            )}
          </div>

          {data && data.total > 0 ? (
            <AdminPagination
              label="Courses pagination"
              page={data.page}
              pageCount={data.pageCount}
              pageSize={state.pageSize}
              pageSizes={COURSE_PAGE_SIZES}
              total={data.total}
              onPageChange={(page) => onChange({ page })}
              onPageSizeChange={(pageSize) => onChange({ pageSize })}
            />
          ) : null}
        </div>
      )}

      {actions.dialogs}
    </PageContainer>
  );
}
