import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useSearch } from "@tanstack/react-router";
import { z } from "zod";
import { toast } from "sonner";
import {
  ArrowLeft,
  FolderPlus,
  Layers,
  Loader2,
  MoreHorizontal,
  Plus,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { StatCard } from "@/components/common/StatCard";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState, ErrorState } from "@/components/common/states";
import { StudentStats } from "@/components/students/StudentStats";
import { StudentFilters, type StudentFilterState } from "@/components/students/StudentFilters";
import { StudentTable, type StudentSortKey } from "@/components/students/StudentTable";
import { StudentForm } from "@/components/students/StudentForm";
import { StudentGroupDetailsDrawer } from "@/components/students/StudentGroupDetailsDrawer";
import { ImportStudentsWizard } from "@/components/students/ImportStudentsWizard";
import { downloadCsv } from "@/components/admin/students/studentMeta";
import { ApiError, errorMessage } from "@/api/client";
import type { StudentListParams } from "@/api/students";
import type { StudentStatus } from "@/data/students";
import {
  fetchAllStudents,
  formatJoined,
  useGroupsList,
  useStudentActions,
  useStudentDetail,
  useStudentFormOptions,
  useStudentsPage,
} from "@/hooks/useStudents";

const studentsSearchSchema = z.object({
  id: z.string().optional(),
  tab: z.string().optional(),
});

export const Route = createFileRoute("/_shell/students/")({
  validateSearch: studentsSearchSchema,
  head: () => ({
    meta: [
      { title: "Students — TST Partner Platform" },
      {
        name: "description",
        content: "Manage students, profiles, enrollments and learning activity.",
      },
      { property: "og:title", content: "Students — TST Partner Platform" },
      {
        property: "og:description",
        content: "Manage students, profiles, enrollments and learning activity.",
      },
    ],
  }),
  component: AllStudentsPage,
});

const DEFAULT_FILTERS: StudentFilterState = {
  search: "",
  status: "all",
  course: "all",
  group: "all",
  enrollment: "all",
  dateRange: "all",
};

const STATUS_DONE: Record<StudentStatus, string> = {
  active: "activated",
  inactive: "deactivated",
  suspended: "suspended",
  pending: "marked as pending",
};

/** Filter state → GET /api/students query (all filtering happens on the server). */
function toParams(f: StudentFilterState, search: string): StudentListParams {
  const p: StudentListParams = {};
  if (search.trim()) p.q = search.trim();
  if (f.status === "completed") p.enrollment_status = "completed";
  else if (f.status !== "all") p.status = f.status as StudentStatus;
  if (f.course !== "all") p.course = f.course;
  if (f.group !== "all") p.group = f.group;
  if (f.enrollment !== "all")
    p.enrollments = f.enrollment as Exclude<StudentListParams["enrollments"], undefined>;
  if (f.dateRange !== "all")
    p.registered = f.dateRange as Exclude<StudentListParams["registered"], undefined>;
  return p;
}

function AllStudentsPage() {
  const search = useSearch({ from: "/_shell/students/" });
  const navigate = Route.useNavigate();
  const tab = search.tab ?? (search.id ? "add" : "all");
  const setTab = (t: string) =>
    void navigate({
      search: (prev) => ({ ...prev, tab: t, id: t === "add" ? prev.id : undefined }),
    });

  const options = useStudentFormOptions();
  const actions = useStudentActions();
  const [filters, setFilters] = useState<StudentFilterState>(DEFAULT_FILTERS);
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<StudentSortKey>("joined");
  const [dir, setDir] = useState<"asc" | "desc">("desc");
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(filters.search), 300);
    return () => clearTimeout(t);
  }, [filters.search]);

  const baseParams = useMemo(() => toParams(filters, debounced), [filters, debounced]);
  // Any filter change starts again at page 1.
  useEffect(() => setPage(1), [baseParams]);
  const list = useStudentsPage({ ...baseParams, sort, dir, page, per_page: 10 });

  async function run(label: string, p: Promise<unknown>) {
    try {
      await p;
      toast.success(label);
    } catch (e) {
      toast.error(errorMessage(e, "Something went wrong. Please try again."));
      throw e;
    }
  }

  function handleSort(key: StudentSortKey) {
    if (sort === key) setDir(dir === "asc" ? "desc" : "asc");
    else {
      setSort(key);
      setDir(key === "joined" || key === "courses" ? "desc" : "asc");
    }
  }

  async function handleExport(ids: string[]) {
    setExporting(true);
    try {
      const all = await fetchAllStudents({ ...baseParams, sort, dir });
      const rows = ids.length ? all.filter((s) => ids.includes(s.id)) : all;
      downloadCsv(
        `TST_Students_Export_${new Date().toISOString().slice(0, 10)}.csv`,
        ["Learner No.", "Name", "Email", "Phone", "Group", "Courses", "Account", "Registered"],
        rows.map((s) => [
          s.id,
          s.name,
          s.email,
          s.phone,
          s.studentGroup,
          s.coursesCount,
          s.status,
          s.joinedAt,
        ]),
      );
      toast.success(`Exported ${rows.length} ${rows.length === 1 ? "student" : "students"}.`);
    } catch (e) {
      toast.error(errorMessage(e, "Export failed. Please try again."));
    } finally {
      setExporting(false);
    }
  }

  return (
    <PageContainer>
      <PageHeader
        title="Students"
        description="Manage students, profiles, enrollments and learning activity."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5"
              onClick={() => setTab("import")}
            >
              <Upload className="size-4" />
              Import Students
            </Button>
            <Button size="sm" className="h-9 gap-1.5" onClick={() => setTab("add")}>
              <Plus className="size-4" />
              Add Student
            </Button>
          </div>
        }
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="all">All Students</TabsTrigger>
          <TabsTrigger value="add">{search.id ? "Edit Student" : "Add Student"}</TabsTrigger>
          <TabsTrigger value="groups">Student Groups</TabsTrigger>
          <TabsTrigger value="import">Import Students</TabsTrigger>
        </TabsList>

        <TabsContent value="all">
          <div className="space-y-5">
            <StudentStats stats={list.data?.stats} />

            <StudentFilters
              filters={filters}
              onChange={setFilters}
              onReset={() => setFilters(DEFAULT_FILTERS)}
              courses={options.data?.courses ?? []}
              groups={options.data?.groups ?? []}
            />

            {list.error && !list.data ? (
              <div className="rounded-xl border border-border bg-card py-10 shadow-card">
                <ErrorState title="We couldn't load students" onRetry={list.refetch} />
              </div>
            ) : (
              <StudentTable
                students={list.students}
                total={list.data?.pagination.total ?? 0}
                page={list.data?.pagination.page ?? page}
                totalPages={list.data?.pagination.totalPages ?? 1}
                loading={list.loading}
                fetching={list.fetching}
                sort={sort}
                dir={dir}
                onSort={handleSort}
                onPageChange={setPage}
                onStatusChange={(id, status) =>
                  void run(`Student ${STATUS_DONE[status]}`, actions.setStatus(id, status)).catch(
                    () => {},
                  )
                }
                onBulkStatusChange={(ids, status) =>
                  run(
                    `${ids.length} ${ids.length === 1 ? "student" : "students"} ${STATUS_DONE[status]}`,
                    actions.bulkStatus(ids, status),
                  ).catch(() => {})
                }
                onDeleteStudent={(id) =>
                  void run(
                    "Student archived — linked records were kept",
                    actions.archive(id),
                  ).catch(() => {})
                }
                onBulkAssignGroup={(ids, groupId) =>
                  run(
                    groupId
                      ? `Assigned ${ids.length} student(s) to the group`
                      : `Removed ${ids.length} student(s) from their groups`,
                    actions.assignGroup(ids, groupId),
                  )
                }
                onExport={(ids) => void handleExport(ids)}
                exporting={exporting}
              />
            )}
          </div>
        </TabsContent>

        <TabsContent value="add">
          <AddStudentPanel studentId={search.id ?? null} onSwitchTab={setTab} />
        </TabsContent>

        <TabsContent value="groups">
          <StudentGroupsPanel />
        </TabsContent>

        <TabsContent value="import">
          <ImportStudentsPanel onSwitchTab={setTab} />
        </TabsContent>
      </Tabs>
    </PageContainer>
  );
}

function AddStudentPanel({
  studentId,
  onSwitchTab,
}: {
  studentId: string | null;
  onSwitchTab: (tab: string) => void;
}) {
  const detail = useStudentDetail(studentId);
  const isEditing = Boolean(studentId);
  const student = detail.data?.student ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={isEditing ? `Edit Student${student ? `: ${student.name}` : ""}` : "Add Student"}
        description={
          isEditing
            ? `Update contact, account and group information for student ${studentId}.`
            : "Register a new learner and optionally enroll them in a course."
        }
        actions={
          <Button
            variant="outline"
            size="sm"
            className="h-9 gap-1.5"
            onClick={() => onSwitchTab("all")}
          >
            <ArrowLeft className="size-4" />
            Back to Students
          </Button>
        }
      />

      <div className="pt-2">
        {isEditing && detail.loading ? (
          <div className="max-w-4xl space-y-4" aria-busy="true">
            <Skeleton className="h-64 rounded-xl" />
            <Skeleton className="h-40 rounded-xl" />
          </div>
        ) : isEditing && !student ? (
          <div className="max-w-4xl rounded-xl border border-border bg-card py-8 shadow-card">
            <ErrorState
              title={detail.notFound ? "Student not found" : "We couldn't load this student"}
              onRetry={detail.refetch}
            />
          </div>
        ) : (
          <StudentForm key={student?.id ?? "new"} initialData={student} isEditing={isEditing} />
        )}
      </div>
    </div>
  );
}

function StudentGroupsPanel() {
  const actions = useStudentActions();
  const options = useStudentFormOptions();
  const [searchQuery, setSearchQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(searchQuery.trim()), 300);
    return () => clearTimeout(t);
  }, [searchQuery]);
  const groups = useGroupsList(debounced);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  // New Group Form State
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupDesc, setNewGroupDesc] = useState("");
  const [newGroupIntake, setNewGroupIntake] = useState("__none");
  const [nameError, setNameError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const items = groups.data?.items ?? [];
  const stats = groups.data?.stats;

  async function handleCreateGroupSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!newGroupName.trim()) {
      setNameError("Group name is required.");
      return;
    }
    setCreating(true);
    try {
      const created = await actions.createGroup({
        name: newGroupName.trim(),
        description: newGroupDesc.trim(),
        intake: newGroupIntake === "__none" ? null : newGroupIntake,
      });
      setCreateModalOpen(false);
      setNewGroupName("");
      setNewGroupDesc("");
      setNewGroupIntake("__none");
      toast.success("Student group created", {
        description: `${created.name} (${created.id}) has been added.`,
      });
    } catch (err) {
      if (err instanceof ApiError && err.errors["name"]) setNameError(err.errors["name"]);
      else toast.error(errorMessage(err, "Couldn't create the group."));
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteGroup(id: string, name: string) {
    setDeleting(id);
    try {
      await actions.archiveGroup(id);
      if (selectedGroup === id) setSelectedGroup(null);
      toast.success("Group deleted", {
        description: `${name} was archived. Its students were kept.`,
      });
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't delete the group."));
    } finally {
      setDeleting(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Student Groups"
        description="Organize candidates into corporate cohorts, intake sessions, and specialized training tracks."
        actions={
          <Button size="sm" onClick={() => setCreateModalOpen(true)} className="h-9 gap-1.5">
            <Plus className="size-4" />
            Create Group
          </Button>
        }
      />

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Groups"
          loading={groups.loading}
          error={groups.error}
          value={(stats?.total ?? 0).toString()}
          changeLabel="Active cohorts and intakes"
          icon={<Layers className="size-4" />}
        />
        <StatCard
          label="Active Groups"
          loading={groups.loading}
          error={groups.error}
          value={(stats?.active ?? 0).toString()}
          changeLabel="Not archived"
          icon={<UserCheck className="size-4" />}
        />
        <StatCard
          label="Total Students"
          loading={groups.loading}
          error={groups.error}
          value={(stats?.studentsInGroups ?? 0).toLocaleString()}
          changeLabel="Assigned to at least one group"
          icon={<Users className="size-4" />}
        />
        <StatCard
          label="Unassigned Students"
          loading={groups.loading}
          error={groups.error}
          value={(stats?.unassigned ?? 0).toLocaleString()}
          changeLabel="Not in any group"
          icon={<UserPlus className="size-4" />}
        />
      </div>

      {/* Search and Table Container */}
      <div className="space-y-4 pt-2">
        <div className="flex items-center justify-between gap-3">
          <Input
            placeholder="Search groups by name or description…"
            aria-label="Search groups"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="max-w-sm h-9.5 bg-card text-sm"
          />
          <span className="text-xs text-muted-foreground hidden sm:inline">
            Showing <strong className="text-foreground">{items.length}</strong> groups
          </span>
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
          {groups.loading ? (
            <div className="space-y-3 p-4" aria-busy="true">
              {[0, 1, 2, 3].map((k) => (
                <Skeleton key={k} className="h-12 w-full" />
              ))}
            </div>
          ) : groups.error ? (
            <div className="py-8">
              <ErrorState title="We couldn't load groups" onRetry={groups.refetch} />
            </div>
          ) : items.length === 0 ? (
            <div className="py-8">
              <EmptyState
                icon={<Layers className="size-5" />}
                title={debounced ? "No groups match your search" : "No groups yet"}
                description={
                  debounced ? "Try another name." : "Create a group to organise students by cohort."
                }
              />
            </div>
          ) : (
            <div className="overflow-x-auto scrollbar-slim">
              <table className="w-full text-left text-sm border-collapse">
                <thead>
                  <tr className="border-b border-border bg-surface/40 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    <th className="px-4 py-3.5">Group Name</th>
                    <th className="px-4 py-3.5">Description</th>
                    <th className="px-4 py-3.5">Students</th>
                    <th className="px-4 py-3.5">Courses</th>
                    <th className="px-4 py-3.5">Created</th>
                    <th className="px-4 py-3.5">Status</th>
                    <th className="px-4 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-foreground">
                  {items.map((group) => (
                    <tr
                      key={group.id}
                      className="hover:bg-surface/50 transition-colors cursor-pointer"
                      onClick={() => setSelectedGroup(group.id)}
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-3">
                          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary font-semibold text-xs">
                            {group.name
                              .split(" ")
                              .map((w) => w[0])
                              .slice(0, 2)
                              .join("")}
                          </span>
                          <div>
                            <p className="font-semibold text-foreground hover:text-primary transition-colors">
                              {group.name}
                            </p>
                            <span className="font-mono text-xs text-muted-foreground">
                              {group.id}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-muted-foreground max-w-xs truncate">
                        {group.description || "—"}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span className="font-medium text-foreground">{group.memberCount}</span>{" "}
                        <span className="text-xs text-muted-foreground">Students</span>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span className="font-medium text-foreground">{group.coursesCount}</span>{" "}
                        <span className="text-xs text-muted-foreground">Courses taken</span>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-muted-foreground whitespace-nowrap">
                        {formatJoined(group.createdAt)}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <StatusBadge status={group.status} />
                      </td>
                      <td
                        className="px-4 py-3.5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setSelectedGroup(group.id)}
                            className="h-8 text-xs"
                          >
                            View
                          </Button>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="size-8"
                                aria-label={`Actions for ${group.name}`}
                              >
                                {deleting === group.id ? (
                                  <Loader2 className="size-4 animate-spin" />
                                ) : (
                                  <MoreHorizontal className="size-4" />
                                )}
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-44">
                              <DropdownMenuItem onClick={() => setSelectedGroup(group.id)}>
                                Manage Students
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onClick={() => void handleDeleteGroup(group.id, group.name)}
                                className="text-destructive focus:text-destructive"
                              >
                                <Trash2 className="mr-2 size-3.5" />
                                Delete Group
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <StudentGroupDetailsDrawer
        groupId={selectedGroup}
        open={Boolean(selectedGroup)}
        onOpenChange={(open) => !open && setSelectedGroup(null)}
      />

      {/* Create Group Modal */}
      <Dialog open={createModalOpen} onOpenChange={(o) => !creating && setCreateModalOpen(o)}>
        <DialogContent className="max-w-md">
          <form onSubmit={(e) => void handleCreateGroupSubmit(e)} noValidate>
            <DialogHeader>
              <div className="flex items-center gap-2">
                <span className="grid size-8 place-items-center rounded-lg bg-primary-soft text-primary">
                  <FolderPlus className="size-4" />
                </span>
                <DialogTitle className="text-base font-semibold">Create Student Group</DialogTitle>
              </div>
              <DialogDescription className="text-xs text-muted-foreground pt-1">
                Establish a new intake batch, enterprise cohort, or study track.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4 text-xs">
              <div className="space-y-1.5">
                <Label htmlFor="gname">Group Name *</Label>
                <Input
                  id="gname"
                  placeholder="e.g. October 2026 Weekend Batch"
                  value={newGroupName}
                  aria-invalid={Boolean(nameError)}
                  onChange={(e) => {
                    setNewGroupName(e.target.value);
                    setNameError(null);
                  }}
                  className="h-9.5 text-xs"
                />
                {nameError ? (
                  <p role="alert" className="text-xs text-destructive">
                    {nameError}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="gdesc">Description</Label>
                <Textarea
                  id="gdesc"
                  rows={2}
                  placeholder="Brief summary of cohort purpose and schedule"
                  value={newGroupDesc}
                  onChange={(e) => setNewGroupDesc(e.target.value)}
                  className="resize-none text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="gintake">Linked Intake</Label>
                <Select value={newGroupIntake} onValueChange={setNewGroupIntake}>
                  <SelectTrigger id="gintake" className="h-9.5 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none">None</SelectItem>
                    {options.data?.intakes.map((i) => (
                      <SelectItem key={i.id} value={i.id}>
                        {i.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCreateModalOpen(false)}
                className="h-9 text-xs"
                disabled={creating}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" className="h-9 text-xs" disabled={creating}>
                {creating ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : null}
                Create Group
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ImportStudentsPanel({ onSwitchTab }: { onSwitchTab: (tab: string) => void }) {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Import Students"
        description="Upload a CSV file to register students in bulk, enroll them in courses and assign them to groups."
        actions={
          <Button
            variant="outline"
            size="sm"
            className="h-9 gap-1.5"
            onClick={() => onSwitchTab("all")}
          >
            <ArrowLeft className="size-4" />
            Back to Students
          </Button>
        }
      />

      <div className="pt-2">
        <ImportStudentsWizard />
      </div>
    </div>
  );
}
