import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Columns3,
  Download,
  FolderInput,
  Plus,
  Power,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import {
  fetchStudentRowsForExport,
  useStudentGroups,
  useStudentMutations,
  useStudentOptions,
  useStudentsList,
} from "@/hooks/useAdminStudents";
import { useCan } from "@/hooks/useCan";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { MockScenario } from "@/services/adminDashboardApi";
import {
  type SortKey,
  type StudentListQuery,
  type StudentRow,
  type StudentStatus,
} from "@/services/adminStudentsApi";
import { AdminKpiCard } from "../dashboard/AdminKpiCard";
import { AdminPagination } from "../common/AdminPagination";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { AssignGroupDialog, EnrollDialog } from "./StudentDialogs";
import { StudentsTable } from "./StudentsTable";
import {
  COLUMNS,
  DEFAULT_COLUMNS,
  STUDENT_PAGE_SIZES,
  downloadCsv,
  formatDay,
  type ColumnKey,
  type RowAction,
} from "./studentMeta";

export type StudentsPageState = Omit<StudentListQuery, "page" | "pageSize"> & {
  page: number;
  pageSize: number;
};

const COLUMNS_KEY = "tst.admin.students.columns";
const SEARCH_DEBOUNCE_MS = 300;

function useVisibleColumns() {
  const [visible, setVisible] = useState<Set<ColumnKey>>(new Set(DEFAULT_COLUMNS));
  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(COLUMNS_KEY) ?? "null") as unknown;
      if (Array.isArray(saved)) {
        setVisible(
          new Set(saved.filter((key): key is ColumnKey => COLUMNS.some((c) => c.key === key))),
        );
      }
    } catch {
      // Ignore unreadable preferences.
    }
  }, []);
  function toggle(key: ColumnKey, on: boolean) {
    setVisible((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      try {
        window.localStorage.setItem(COLUMNS_KEY, JSON.stringify([...next]));
      } catch {
        // Storage unavailable — the choice lasts for this visit only.
      }
      return next;
    });
  }
  return { visible, toggle };
}

function exportStudents(rows: StudentRow[], filename: string) {
  downloadCsv(
    filename,
    [
      "Student ID",
      "First name",
      "Last name",
      "Email",
      "Phone",
      "City",
      "Group",
      "Courses",
      "Status",
      "Joined",
    ],
    rows.map((row) => [
      row.id,
      row.firstName,
      row.lastName,
      row.email,
      row.phone,
      row.city,
      row.groupName ?? "",
      row.courseTitles.join("; "),
      row.status,
      formatDay(row.joinedAt),
    ]),
  );
}

const STATUS_VERB: Record<StudentStatus, string> = {
  active: "Activate",
  inactive: "Deactivate",
  suspended: "Suspend",
  pending: "Mark as pending",
};
const STATUS_DONE: Record<StudentStatus, string> = {
  active: "activated",
  inactive: "deactivated",
  suspended: "suspended",
  pending: "marked as pending",
};

type Confirm =
  | { kind: "delete"; ids: string[]; label: string }
  | { kind: "status"; ids: string[]; label: string; status: StudentStatus };

export function StudentsListPage({
  state,
  scenario,
  onChange,
  onReset,
}: {
  state: StudentsPageState;
  scenario: MockScenario;
  onChange: (patch: Partial<StudentsPageState>) => void;
  onReset: () => void;
}) {
  const list = useStudentsList(state, scenario);
  const groups = useStudentGroups();
  const mutations = useStudentMutations();
  const options = useStudentOptions();
  const can = useCan();
  const { visible, toggle } = useVisibleColumns();

  // Debounced search that never overwrites newer keystrokes (see Activity page).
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

  // Selection survives paging but resets when the filters change what's listed.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const filterKey = `${state.search}|${state.status}|${state.groupId}|${state.courseId}`;
  useEffect(() => setSelected(new Set()), [filterKey]);

  const [enrollTarget, setEnrollTarget] = useState<{ id: string; name: string } | null>(null);
  const [groupTarget, setGroupTarget] = useState<{
    ids: string[];
    label: string;
    currentGroupId: string | null;
  } | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [exporting, setExporting] = useState(false);

  const data = list.data;
  const rows = data?.items ?? [];
  const filtered =
    state.search !== "" ||
    state.status !== "all" ||
    state.groupId !== "all" ||
    state.courseId !== "all";
  const selectedIds = [...selected];
  const selectionLabel = `${selected.size} ${selected.size === 1 ? "student" : "students"}`;

  async function changeStatus(ids: string[], status: StudentStatus, label: string, undo = true) {
    try {
      await mutations.setStatus(ids, status);
      toast.success(`${label} ${STATUS_DONE[status]}.`, {
        action: undo
          ? {
              label: "Undo",
              onClick: () =>
                void changeStatus(ids, status === "active" ? "inactive" : "active", label, false),
            }
          : undefined,
      });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Couldn't update the status. Please try again.",
      );
    }
  }

  function handleRowAction(action: RowAction, row: StudentRow) {
    if (action === "enroll") setEnrollTarget({ id: row.id, name: row.name });
    if (action === "group")
      setGroupTarget({ ids: [row.id], label: row.name, currentGroupId: row.groupId });
    if (action === "toggleStatus")
      void changeStatus([row.id], row.status === "active" ? "inactive" : "active", row.name);
    if (action === "delete") setConfirm({ kind: "delete", ids: [row.id], label: row.name });
  }

  async function runExport(ids?: string[]) {
    setExporting(true);
    try {
      const exportRows = await fetchStudentRowsForExport(state, ids);
      const stamp = new Date().toISOString().slice(0, 10);
      exportStudents(exportRows, `students-${ids ? "selected" : "filtered"}-${stamp}.csv`);
      toast.success(
        `Exported ${exportRows.length} ${exportRows.length === 1 ? "student" : "students"}.`,
      );
    } catch {
      toast.error("Export failed. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  function toggleSort(key: SortKey) {
    onChange(
      state.sort === key
        ? { sort: key, dir: state.dir === "asc" ? "desc" : "asc" }
        : { sort: key, dir: key === "joined" || key === "courses" ? "desc" : "asc" },
    );
  }

  const stats = data?.stats;

  return (
    <PageContainer>
      <PageHeader
        title="Students"
        description="Manage learner profiles, enrollments and groups."
        actions={
          <>
            {can("students.import") ? (
              <Button asChild variant="outline" size="sm" className="h-9">
                <Link to="/admin/students/import">
                  <Upload className="size-4" />
                  Import
                </Link>
              </Button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-9" disabled={exporting || !data}>
                  <Download className="size-4" />
                  {exporting ? "Exporting…" : "Export"}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem
                  onSelect={() => void runExport()}
                  disabled={!data || data.total === 0}
                >
                  {filtered ? "Filtered students" : "All students"} (
                  {formatNumber(data?.total ?? 0)})
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => void runExport(selectedIds)}
                  disabled={selected.size === 0}
                >
                  Selected students ({selected.size})
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {can("students.create") ? (
              <Button asChild size="sm" className="h-9">
                <Link to="/admin/students/add">
                  <Plus className="size-4" />
                  Add student
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      {list.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load students"
            description="Check your connection and try again."
            onRetry={list.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <AdminKpiCard
              label="Total Students"
              value={formatNumber(stats?.total ?? 0)}
              hint="All registered learners"
              icon={<Users className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Active"
              value={formatNumber(stats?.active ?? 0)}
              hint="Can access the portal"
              icon={<UserCheck className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="Inactive"
              value={formatNumber(stats?.inactive ?? 0)}
              hint="Portal access paused"
              icon={<UserX className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
            <AdminKpiCard
              label="New This Month"
              value={formatNumber(stats?.newThisMonth ?? 0)}
              hint="Joined since the 1st"
              icon={<UserPlus className="size-4" />}
              loading={list.loading}
              error={list.error}
            />
          </div>

          {/* Toolbar */}
          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-card xl:flex-row xl:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchDraft}
                onChange={(event) => setSearchDraft(event.target.value)}
                placeholder="Search name, ID, email, phone or city…"
                aria-label="Search students"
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
                  onChange({ status: status as StudentsPageState["status"] })
                }
              >
                <SelectTrigger className="h-9 text-xs xl:w-[140px]" aria-label="Status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                  <SelectItem value="suspended">Suspended</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                </SelectContent>
              </Select>
              <Select value={state.groupId} onValueChange={(groupId) => onChange({ groupId })}>
                <SelectTrigger className="h-9 text-xs xl:w-[190px]" aria-label="Group">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All groups</SelectItem>
                  <SelectItem value="none">No group</SelectItem>
                  {groups.data?.map((group) => (
                    <SelectItem key={group.id} value={group.id}>
                      {group.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={state.courseId} onValueChange={(courseId) => onChange({ courseId })}>
                <SelectTrigger className="h-9 text-xs xl:w-[190px]" aria-label="Course">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All courses</SelectItem>
                  {options.courses.map((course) => (
                    <SelectItem key={course.id} value={course.id}>
                      {course.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="h-9">
                    <Columns3 className="size-4" />
                    Columns
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuLabel className="text-xs">Show columns</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {COLUMNS.map((column) => (
                    <DropdownMenuCheckboxItem
                      key={column.key}
                      checked={visible.has(column.key)}
                      onCheckedChange={(on) => toggle(column.key, on === true)}
                      onSelect={(event) => event.preventDefault()}
                    >
                      {column.label}
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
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
          </div>

          {/* Bulk actions */}
          {selected.size > 0 ? (
            <div
              role="region"
              aria-label="Bulk actions"
              className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary-soft/60 px-4 py-2.5"
            >
              <span className="mr-2 text-sm font-medium text-foreground">
                {selectionLabel} selected
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-8 bg-card"
                disabled={!can("students.groups")}
                onClick={() =>
                  setGroupTarget({ ids: selectedIds, label: selectionLabel, currentGroupId: null })
                }
              >
                <FolderInput className="size-3.5" />
                Assign group
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-8 bg-card"
                disabled={!can("students.edit")}
                onClick={() =>
                  setConfirm({
                    kind: "status",
                    ids: selectedIds,
                    label: selectionLabel,
                    status: "active",
                  })
                }
              >
                <UserCheck className="size-3.5" />
                Activate
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-8 bg-card"
                disabled={!can("students.edit")}
                onClick={() =>
                  setConfirm({
                    kind: "status",
                    ids: selectedIds,
                    label: selectionLabel,
                    status: "inactive",
                  })
                }
              >
                <Power className="size-3.5" />
                Deactivate
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-8 bg-card"
                disabled={!can("students.edit")}
                onClick={() =>
                  setConfirm({
                    kind: "status",
                    ids: selectedIds,
                    label: selectionLabel,
                    status: "suspended",
                  })
                }
              >
                <UserX className="size-3.5" />
                Suspend
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-8 bg-card"
                onClick={() => void runExport(selectedIds)}
                disabled={exporting}
              >
                <Download className="size-3.5" />
                Export
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-8 bg-card text-destructive hover:text-destructive"
                disabled={!can("students.delete")}
                onClick={() =>
                  setConfirm({ kind: "delete", ids: selectedIds, label: selectionLabel })
                }
              >
                <Trash2 className="size-3.5" />
                Delete
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto h-8"
                onClick={() => setSelected(new Set())}
              >
                Clear selection
              </Button>
            </div>
          ) : null}

          <div
            className={cn("transition-opacity", list.refreshing && "opacity-60")}
            aria-busy={list.refreshing}
          >
            {list.loading ? (
              <div className="rounded-xl border border-border bg-card shadow-card">
                <LoadingState rows={8} />
              </div>
            ) : rows.length === 0 ? (
              <div className="rounded-xl border border-border bg-card shadow-card">
                <EmptyState
                  icon={<Users className="size-5" />}
                  title={filtered ? "No students match your filters" : "No students yet"}
                  description={
                    filtered
                      ? "Try a different search, or clear some filters."
                      : "Add your first student or import a list to get started."
                  }
                  action={
                    filtered ? (
                      <Button variant="outline" size="sm" onClick={onReset}>
                        Clear filters
                      </Button>
                    ) : (
                      <div className="flex gap-2">
                        <Button asChild variant="outline" size="sm">
                          <Link to="/admin/students/import">Import students</Link>
                        </Button>
                        <Button asChild size="sm">
                          <Link to="/admin/students/add">Add student</Link>
                        </Button>
                      </div>
                    )
                  }
                />
              </div>
            ) : (
              <StudentsTable
                rows={rows}
                groups={groups.data}
                visible={visible}
                sort={state.sort}
                dir={state.dir}
                selected={selected}
                onSort={toggleSort}
                onToggleRow={(id, checked) =>
                  setSelected((prev) => {
                    const next = new Set(prev);
                    if (checked) next.add(id);
                    else next.delete(id);
                    return next;
                  })
                }
                onTogglePage={(checked) =>
                  setSelected((prev) => {
                    const next = new Set(prev);
                    rows.forEach((row) => (checked ? next.add(row.id) : next.delete(row.id)));
                    return next;
                  })
                }
                onAction={handleRowAction}
                can={can}
              />
            )}
          </div>

          {data && data.total > 0 ? (
            <AdminPagination
              label="Students pagination"
              page={data.page}
              pageCount={data.pageCount}
              pageSize={state.pageSize}
              pageSizes={STUDENT_PAGE_SIZES}
              total={data.total}
              onPageChange={(page) => onChange({ page })}
              onPageSizeChange={(pageSize) => onChange({ pageSize })}
            />
          ) : null}
        </div>
      )}

      <EnrollDialog
        student={enrollTarget}
        onOpenChange={(open) => !open && setEnrollTarget(null)}
      />
      <AssignGroupDialog
        target={groupTarget}
        onOpenChange={(open) => !open && setGroupTarget(null)}
        onDone={() => setSelected(new Set())}
      />
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        destructive={confirm?.kind === "delete"}
        title={
          confirm?.kind === "delete"
            ? `Delete ${confirm.label}?`
            : confirm?.kind === "status"
              ? `${STATUS_VERB[confirm.status]} ${confirm.label}?`
              : ""
        }
        description={
          confirm?.kind === "delete"
            ? "They'll be archived and lose portal access. Their orders, payments, enrollments and history are kept."
            : confirm?.status === "active"
              ? "They'll regain access to the learner portal."
              : "They won't be able to sign in to the learner portal until reactivated."
        }
        confirmLabel={
          confirm?.kind === "delete" ? "Delete" : STATUS_VERB[confirm?.status ?? "inactive"]
        }
        onConfirm={async () => {
          if (!confirm) return;
          if (confirm.kind === "delete") {
            try {
              const count = await mutations.remove(confirm.ids);
              toast.success(`${count === 1 ? confirm.label : `${count} students`} archived.`);
              setSelected((prev) => new Set([...prev].filter((id) => !confirm.ids.includes(id))));
            } catch (error) {
              toast.error(
                error instanceof Error ? error.message : "Couldn't delete. Please try again.",
              );
              throw new Error("delete failed");
            }
          } else {
            await changeStatus(confirm.ids, confirm.status, confirm.label);
            setSelected(new Set());
          }
        }}
      />
    </PageContainer>
  );
}
