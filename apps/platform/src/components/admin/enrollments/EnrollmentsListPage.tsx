import { useEffect, useRef, useState } from "react";
import { Ban, CircleCheck, GraduationCap, Plus, RotateCcw, Search, Users, X } from "lucide-react";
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
import { useEnrollmentOptions, useEnrollmentsList } from "@/hooks/useAdminEnrollments";
import { useCan } from "@/hooks/useCan";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { INTAKES } from "@/lib/intakes";
import type { MockScenario } from "@/services/adminDashboardApi";
import type { EnrollmentListQuery, EnrollmentSortKey } from "./enrollmentTypes";
import { AdminPagination } from "../common/AdminPagination";
import { AdminKpiCard } from "../dashboard/AdminKpiCard";
import { CreateEnrollmentDialog } from "./CreateEnrollmentDialog";
import { EnrollmentsTable } from "./EnrollmentsTable";
import {
  ENROLLMENT_PAGE_SIZES,
  ENROLLMENT_STATUSES,
  ENROLLMENT_STATUS_META,
} from "./enrollmentMeta";
import { useEnrollmentActions } from "./useEnrollmentActions";

export type EnrollmentsPageState = EnrollmentListQuery;

const SEARCH_DEBOUNCE_MS = 300;
const TITLES: Record<string, string> = {
  active: "Active enrollments",
  completed: "Completed enrollments",
  cancelled: "Cancelled enrollments",
  pending: "Pending enrollments",
  suspended: "Suspended enrollments",
};

export function EnrollmentsListPage({
  state,
  scenario,
  onChange,
  onReset,
  createRequested = false,
  onCreateOpened,
}: {
  state: EnrollmentsPageState;
  scenario: MockScenario;
  onChange: (patch: Partial<EnrollmentsPageState>) => void;
  onReset: () => void;
  /** ?create=1 (from Quick Actions) opens the Create enrollment dialog. */
  createRequested?: boolean;
  onCreateOpened?: () => void;
}) {
  const list = useEnrollmentsList(state, scenario);
  const options = useEnrollmentOptions();
  const can = useCan();
  const actions = useEnrollmentActions();
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    if (!createRequested) return;
    setCreating(true);
    onCreateOpened?.();
  }, [createRequested, onCreateOpened]);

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
    state.courseId !== "all" ||
    state.intake !== "all";

  function toggleSort(key: EnrollmentSortKey) {
    onChange(
      state.sort === key
        ? { sort: key, dir: state.dir === "asc" ? "desc" : "asc" }
        : { sort: key, dir: key === "student" ? "asc" : "desc" },
    );
  }

  return (
    <PageContainer>
      <PageHeader
        title={TITLES[state.status] ?? "Enrollments"}
        description="Track who is studying what, their progress and completion."
        actions={
          can("enrollments.create") ? (
            <Button size="sm" className="h-9" onClick={() => setCreating(true)}>
              <Plus className="size-4" />
              Create enrollment
            </Button>
          ) : undefined
        }
      />

      {list.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load enrollments"
            description="Check your connection and try again."
            onRetry={list.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <AdminKpiCard
              label="Total Enrollments"
              value={formatNumber(stats?.total ?? 0)}
              hint={`${formatNumber(stats?.pending ?? 0)} pending · ${formatNumber(stats?.suspended ?? 0)} suspended`}
              icon={<Users className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Active"
              value={formatNumber(stats?.active ?? 0)}
              hint="Currently studying"
              icon={<GraduationCap className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Completed"
              value={formatNumber(stats?.completed ?? 0)}
              hint="Finished the course"
              icon={<CircleCheck className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Cancelled"
              value={formatNumber(stats?.cancelled ?? 0)}
              hint="Access removed"
              icon={<Ban className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-card xl:flex-row xl:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Search student, email, course or enrollment ID…"
                aria-label="Search enrollments"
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
                  onChange({ status: status as EnrollmentsPageState["status"] })
                }
              >
                <SelectTrigger className="h-9 text-xs xl:w-[150px]" aria-label="Status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  {ENROLLMENT_STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {ENROLLMENT_STATUS_META[s].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={state.courseId} onValueChange={(courseId) => onChange({ courseId })}>
                <SelectTrigger className="h-9 text-xs xl:w-[210px]" aria-label="Course">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All courses</SelectItem>
                  {(options.data?.courses ?? []).map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>
                      {c.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={state.intake} onValueChange={(intake) => onChange({ intake })}>
                <SelectTrigger className="h-9 text-xs xl:w-[160px]" aria-label="Intake">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All intakes</SelectItem>
                  {INTAKES.map((i) => (
                    <SelectItem key={i.id} value={i.id}>
                      {i.label}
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
                  icon={<GraduationCap className="size-5" />}
                  title={filtered ? "No enrollments match your filters" : "No enrollments yet"}
                  description={
                    filtered
                      ? "Try a different search or filter."
                      : "Enroll a student to get started."
                  }
                  action={
                    filtered ? (
                      <Button variant="outline" size="sm" onClick={onReset}>
                        Clear filters
                      </Button>
                    ) : can("enrollments.create") ? (
                      <Button size="sm" onClick={() => setCreating(true)}>
                        Create enrollment
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <EnrollmentsTable
                rows={data.items}
                sort={state.sort}
                dir={state.dir}
                onSort={toggleSort}
                onAction={actions.run}
              />
            )}
          </div>

          {data && data.total > 0 ? (
            <AdminPagination
              label="Enrollments pagination"
              page={data.page}
              pageCount={data.pageCount}
              pageSize={state.pageSize}
              pageSizes={ENROLLMENT_PAGE_SIZES}
              total={data.total}
              onPageChange={(page) => onChange({ page })}
              onPageSizeChange={(pageSize) => onChange({ pageSize })}
            />
          ) : null}
        </div>
      )}

      <CreateEnrollmentDialog open={creating} onOpenChange={setCreating} />
      {actions.dialogs}
    </PageContainer>
  );
}
