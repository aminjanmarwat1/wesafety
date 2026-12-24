import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Loader2,
  MoreHorizontal,
  Pencil,
  Trash2,
  UserCheck,
  UserX,
  Users,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/common/StatusBadge";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Student, StudentStatus } from "@/data/students";
import { StudentDeleteModal } from "./StudentDeleteModal";
import { AssignGroupModal } from "./AssignGroupModal";
import { StudentDetailsDrawer } from "./StudentDetailsDrawer";

export type StudentSortKey = "name" | "id" | "courses" | "status" | "joined";

interface StudentTableProps {
  /** The current page of students (search, filters, sort and paging run on the server). */
  students: Student[];
  total: number;
  page: number;
  totalPages: number;
  loading: boolean;
  fetching: boolean;
  sort: StudentSortKey;
  dir: "asc" | "desc";
  onSort: (key: StudentSortKey) => void;
  onPageChange: (page: number) => void;
  onStatusChange: (id: string, status: StudentStatus) => void;
  onBulkStatusChange: (ids: string[], status: StudentStatus) => Promise<void> | void;
  onDeleteStudent: (id: string) => void;
  onBulkAssignGroup: (ids: string[], groupId: string | null) => Promise<void>;
  onExport: (ids: string[]) => void;
  exporting?: boolean;
}

function SortTh({
  label,
  k,
  sort,
  dir,
  onSort,
}: {
  label: string;
  k: StudentSortKey;
  sort: StudentSortKey;
  dir: "asc" | "desc";
  onSort: (k: StudentSortKey) => void;
}) {
  const active = sort === k;
  const Icon = !active ? ArrowUpDown : dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined}
      className="px-4 py-3.5"
    >
      <button
        type="button"
        onClick={() => onSort(k)}
        className={cn(
          "flex items-center gap-1.5 uppercase select-none hover:text-foreground",
          active && "text-foreground",
        )}
      >
        <span>{label}</span>
        <Icon className={cn("size-3", !active && "opacity-60")} />
      </button>
    </th>
  );
}

export function StudentTable({
  students,
  total,
  page,
  totalPages,
  loading,
  fetching,
  sort,
  dir,
  onSort,
  onPageChange,
  onStatusChange,
  onBulkStatusChange,
  onDeleteStudent,
  onBulkAssignGroup,
  onExport,
  exporting = false,
}: StudentTableProps) {
  // Selection state (kept across pages)
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Modals / Drawers state
  const [activePreviewStudent, setActivePreviewStudent] = useState<Student | null>(null);
  const [deleteTargetStudent, setDeleteTargetStudent] = useState<Student | null>(null);
  const [assignGroupTargetIds, setAssignGroupTargetIds] = useState<string[]>([]);
  const [assignGroupModalOpen, setAssignGroupModalOpen] = useState(false);

  const allOnPageSelected =
    students.length > 0 && students.every((s) => selectedIds.includes(s.id));

  function toggleSelectAll() {
    const pageIds = students.map((s) => s.id);
    if (allOnPageSelected) setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    else setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
  }

  function toggleSelectRow(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]));
  }

  return (
    <div className="space-y-3">
      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary-soft/60 px-4 py-2.5 text-sm">
          <div className="flex items-center gap-2 text-foreground font-medium">
            <span className="grid size-6 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
              {selectedIds.length}
            </span>
            <span>students selected</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => void onBulkStatusChange(selectedIds, "active")}
              className="h-8 text-xs bg-card hover:bg-surface"
            >
              <UserCheck className="mr-1.5 size-3.5 text-success" />
              Activate
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void onBulkStatusChange(selectedIds, "inactive")}
              className="h-8 text-xs bg-card hover:bg-surface"
            >
              <UserX className="mr-1.5 size-3.5 text-muted-foreground" />
              Deactivate
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void onBulkStatusChange(selectedIds, "suspended")}
              className="h-8 text-xs bg-card hover:bg-surface"
            >
              <UserX className="mr-1.5 size-3.5 text-destructive" />
              Suspend
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setAssignGroupTargetIds(selectedIds);
                setAssignGroupModalOpen(true);
              }}
              className="h-8 text-xs bg-card hover:bg-surface"
            >
              <Users className="mr-1.5 size-3.5 text-primary" />
              Assign Group
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => onExport(selectedIds)}
              disabled={exporting}
              className="h-8 text-xs bg-card hover:bg-surface"
            >
              <Download className="mr-1.5 size-3.5" />
              Export
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSelectedIds([])}
              className="h-8 text-xs text-muted-foreground hover:text-foreground"
            >
              Clear
            </Button>
          </div>
        </div>
      )}

      {/* Main Responsive Table Card */}
      <div
        className={cn(
          "overflow-hidden rounded-xl border border-border bg-card shadow-card transition-opacity",
          fetching && !loading && "opacity-70",
        )}
        aria-busy={fetching}
      >
        <div className="overflow-x-auto scrollbar-slim">
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="border-b border-border bg-surface/40 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                <th className="w-12 px-4 py-3.5 text-center">
                  <Checkbox
                    checked={allOnPageSelected}
                    onCheckedChange={toggleSelectAll}
                    aria-label="Select all students on page"
                  />
                </th>
                <SortTh label="Student" k="name" sort={sort} dir={dir} onSort={onSort} />
                <SortTh label="Learner No." k="id" sort={sort} dir={dir} onSort={onSort} />
                <th className="px-4 py-3.5">Email</th>
                <th className="px-4 py-3.5">Phone</th>
                <SortTh label="Courses" k="courses" sort={sort} dir={dir} onSort={onSort} />
                <th className="px-4 py-3.5">Enrollment</th>
                <SortTh label="Account" k="status" sort={sort} dir={dir} onSort={onSort} />
                <SortTh label="Registered" k="joined" sort={sort} dir={dir} onSort={onSort} />
                <th className="w-14 px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-border text-foreground">
              {loading ? (
                Array.from({ length: 6 }, (_, i) => (
                  <tr key={i}>
                    <td colSpan={10} className="px-4 py-3">
                      <Skeleton className="h-9 w-full" />
                    </td>
                  </tr>
                ))
              ) : students.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-muted-foreground">
                    No students match your filter criteria.
                  </td>
                </tr>
              ) : (
                students.map((student) => {
                  const isSelected = selectedIds.includes(student.id);
                  return (
                    <tr
                      key={student.id}
                      className={`group transition-colors hover:bg-surface/50 ${
                        isSelected ? "bg-primary-soft/30" : ""
                      }`}
                    >
                      {/* Checkbox */}
                      <td className="px-4 py-3 text-center">
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={() => toggleSelectRow(student.id)}
                          aria-label={`Select ${student.name}`}
                        />
                      </td>

                      {/* Student Name, Avatar & Email */}
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => setActivePreviewStudent(student)}
                            className="relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-secondary text-xs font-semibold text-secondary-foreground transition-transform hover:scale-105"
                            aria-label={`Preview ${student.name}`}
                          >
                            {student.avatar ? (
                              <img src={student.avatar} alt="" className="size-full object-cover" />
                            ) : (
                              initials(student.name)
                            )}
                          </button>
                          <div className="min-w-0">
                            <Link
                              to="/students/$id"
                              params={{ id: student.id }}
                              className="block truncate font-medium text-foreground hover:text-primary transition-colors hover:underline"
                            >
                              {student.name}
                            </Link>
                            <span className="block truncate text-xs text-muted-foreground">
                              {student.studentGroup}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Learner number */}
                      <td className="px-4 py-3 font-mono text-xs font-medium text-muted-foreground">
                        {student.id}
                      </td>

                      {/* Email */}
                      <td className="px-4 py-3 text-muted-foreground truncate max-w-[180px]">
                        {student.email}
                      </td>

                      {/* Phone */}
                      <td className="px-4 py-3 text-muted-foreground text-xs whitespace-nowrap">
                        {student.phone}
                      </td>

                      {/* Courses */}
                      <td className="px-4 py-3 font-medium whitespace-nowrap">
                        {student.coursesCount} {student.coursesCount === 1 ? "Course" : "Courses"}
                      </td>

                      {/* Enrollment status */}
                      <td className="px-4 py-3 whitespace-nowrap">
                        {student.enrollmentStatus === "none" ? (
                          <span className="text-xs text-muted-foreground">Not enrolled</span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5">
                            <StatusBadge status={student.enrollmentStatus} />
                            <span className="text-xs text-muted-foreground">
                              {student.activeEnrollments} active
                            </span>
                          </span>
                        )}
                      </td>

                      {/* Account status */}
                      <td className="px-4 py-3 whitespace-nowrap">
                        <StatusBadge status={student.status} />
                      </td>

                      {/* Registration Date */}
                      <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                        {student.joinedAt}
                      </td>

                      {/* Actions Menu */}
                      <td className="px-4 py-3 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-8 text-muted-foreground hover:text-foreground"
                              aria-label={`Actions for ${student.name}`}
                            >
                              <MoreHorizontal className="size-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48">
                            <DropdownMenuItem asChild>
                              <Link
                                to="/students/$id"
                                params={{ id: student.id }}
                                className="cursor-pointer"
                              >
                                <Eye className="mr-2 size-4 text-muted-foreground" />
                                View Profile
                              </Link>
                            </DropdownMenuItem>

                            <DropdownMenuItem
                              onClick={() => setActivePreviewStudent(student)}
                              className="cursor-pointer"
                            >
                              <Users className="mr-2 size-4 text-muted-foreground" />
                              Quick Preview
                            </DropdownMenuItem>

                            <DropdownMenuItem asChild>
                              <Link
                                to="/students"
                                search={{ id: student.id, tab: "add" }}
                                className="cursor-pointer"
                              >
                                <Pencil className="mr-2 size-4 text-muted-foreground" />
                                Edit Student
                              </Link>
                            </DropdownMenuItem>

                            <DropdownMenuItem asChild>
                              <Link
                                to="/students/$id"
                                params={{ id: student.id }}
                                search={{ tab: "courses" }}
                                className="cursor-pointer"
                              >
                                <BookOpen className="mr-2 size-4 text-muted-foreground" />
                                View Enrollments
                              </Link>
                            </DropdownMenuItem>

                            <DropdownMenuItem
                              onClick={() => {
                                setAssignGroupTargetIds([student.id]);
                                setAssignGroupModalOpen(true);
                              }}
                              className="cursor-pointer"
                            >
                              <Users className="mr-2 size-4 text-muted-foreground" />
                              Assign Group
                            </DropdownMenuItem>

                            <DropdownMenuSeparator />

                            {student.status === "active" ? (
                              <DropdownMenuItem
                                onClick={() => onStatusChange(student.id, "inactive")}
                                className="cursor-pointer text-warning focus:text-warning"
                              >
                                <UserX className="mr-2 size-4" />
                                Deactivate
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem
                                onClick={() => onStatusChange(student.id, "active")}
                                className="cursor-pointer text-success focus:text-success"
                              >
                                <UserCheck className="mr-2 size-4" />
                                Activate
                              </DropdownMenuItem>
                            )}
                            {student.status !== "suspended" ? (
                              <DropdownMenuItem
                                onClick={() => onStatusChange(student.id, "suspended")}
                                className="cursor-pointer text-destructive focus:text-destructive"
                              >
                                <UserX className="mr-2 size-4" />
                                Suspend
                              </DropdownMenuItem>
                            ) : null}

                            <DropdownMenuItem
                              onClick={() => setDeleteTargetStudent(student)}
                              className="cursor-pointer text-destructive focus:text-destructive"
                            >
                              <Trash2 className="mr-2 size-4" />
                              Delete
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs text-muted-foreground">
          <p>
            Showing <strong className="text-foreground">{students.length}</strong> of{" "}
            <strong className="text-foreground">{total}</strong> students
            {fetching && !loading ? (
              <Loader2 className="ml-1.5 inline size-3 animate-spin" aria-label="Updating" />
            ) : null}
          </p>

          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
              className="h-8 px-2.5"
            >
              <ChevronLeft className="mr-1 size-3.5" />
              Previous
            </Button>
            <span className="px-2 font-medium text-foreground">
              Page {page} of {totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => onPageChange(page + 1)}
              className="h-8 px-2.5"
            >
              Next
              <ChevronRight className="ml-1 size-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Slide-over Quick Drawer */}
      <StudentDetailsDrawer
        studentId={activePreviewStudent?.id ?? null}
        open={Boolean(activePreviewStudent)}
        onOpenChange={(open) => !open && setActivePreviewStudent(null)}
      />

      {/* Delete Confirmation Modal */}
      <StudentDeleteModal
        student={deleteTargetStudent}
        open={Boolean(deleteTargetStudent)}
        onOpenChange={(open) => !open && setDeleteTargetStudent(null)}
        onConfirm={(id) => {
          onDeleteStudent(id);
          setSelectedIds((prev) => prev.filter((x) => x !== id));
          setDeleteTargetStudent(null);
        }}
      />

      {/* Assign Group Modal */}
      <AssignGroupModal
        open={assignGroupModalOpen}
        onOpenChange={setAssignGroupModalOpen}
        studentIds={assignGroupTargetIds}
        studentNames={students
          .filter((s) => assignGroupTargetIds.includes(s.id))
          .map((s) => s.name)}
        onAssign={async (groupId) => {
          await onBulkAssignGroup(assignGroupTargetIds, groupId);
          setSelectedIds([]);
        }}
      />
    </div>
  );
}
