import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Ban,
  CircleCheck,
  Eye,
  MoreHorizontal,
  PauseCircle,
  Pencil,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useCan } from "@/hooks/useCan";
import { cn } from "@/lib/utils";
import type { EnrollmentRow, EnrollmentSortKey } from "./enrollmentTypes";
import { StudentAvatar } from "../students/StudentBits";
import { formatDay } from "../students/studentMeta";
import { EnrollmentStatusBadge, ProgressBar } from "./EnrollmentBits";
import { activateLabel, canActivate, canCancel, canComplete, canSuspend } from "./enrollmentMeta";
import type { EnrollmentAction } from "./useEnrollmentActions";

function SortHeader({
  label,
  sortKey,
  sort,
  dir,
  onSort,
  className,
}: {
  label: string;
  sortKey?: EnrollmentSortKey;
  sort: EnrollmentSortKey;
  dir: "asc" | "desc";
  onSort: (key: EnrollmentSortKey) => void;
  className?: string;
}) {
  const active = sortKey !== undefined && sort === sortKey;
  const Icon = !active ? ArrowUpDown : dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined}
      className={cn("whitespace-nowrap px-3 py-3 text-left font-semibold", className)}
    >
      {sortKey ? (
        <button
          type="button"
          onClick={() => onSort(sortKey)}
          className={cn(
            "inline-flex items-center gap-1 rounded-sm uppercase outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring",
            active && "text-foreground",
          )}
        >
          {label}
          <Icon className={cn("size-3.5", !active && "opacity-50")} />
        </button>
      ) : (
        label
      )}
    </th>
  );
}

export function EnrollmentsTable({
  rows,
  sort,
  dir,
  onSort,
  onAction,
}: {
  rows: EnrollmentRow[];
  sort: EnrollmentSortKey;
  dir: "asc" | "desc";
  onSort: (key: EnrollmentSortKey) => void;
  onAction: (action: EnrollmentAction, row: EnrollmentRow) => void;
}) {
  const can = useCan();
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
      <div className="relative overflow-x-auto scrollbar-slim">
        <table className="w-full min-w-[960px] text-sm">
          <thead>
            <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
              <SortHeader
                label="Student"
                sortKey="student"
                sort={sort}
                dir={dir}
                onSort={onSort}
                className="pl-5"
              />
              <SortHeader label="Course" sort={sort} dir={dir} onSort={onSort} />
              <SortHeader label="Enrollment ID" sort={sort} dir={dir} onSort={onSort} />
              <SortHeader
                label="Enrolled"
                sortKey="enrolled"
                sort={sort}
                dir={dir}
                onSort={onSort}
              />
              <SortHeader
                label="Staff-recorded progress"
                sortKey="progress"
                sort={sort}
                dir={dir}
                onSort={onSort}
              />
              <SortHeader label="Status" sort={sort} dir={dir} onSort={onSort} />
              <SortHeader
                label="Completed"
                sortKey="completed"
                sort={sort}
                dir={dir}
                onSort={onSort}
              />
              <th scope="col" className="w-12 px-3 py-3">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                className="border-b border-border/70 last:border-0 hover:bg-surface/70"
              >
                <td className="py-3 pl-5 pr-3">
                  <div className="flex items-center gap-3">
                    <StudentAvatar id={row.studentId} name={row.studentName} size="sm" />
                    <div className="min-w-0 max-w-[170px]">
                      <Link
                        to="/admin/students/$id"
                        params={{ id: row.studentId }}
                        className="block truncate font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
                      >
                        {row.studentName}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">{row.studentEmail}</p>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-3">
                  <div className="max-w-[210px]">
                    <p className="truncate text-foreground" title={row.courseTitle}>
                      {row.courseTitle}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {row.intakeLabel ? `${row.intakeLabel} intake` : "No intake"}
                    </p>
                  </div>
                </td>
                <td className="px-3 py-3">
                  <Link
                    to="/admin/enrollments/$id"
                    params={{ id: row.id }}
                    className="whitespace-nowrap font-mono text-xs font-semibold outline-none hover:text-primary hover:underline focus-visible:underline"
                  >
                    {row.id}
                  </Link>
                </td>
                <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">
                  {formatDay(row.enrolledAt)}
                </td>
                <td className="w-[150px] px-3 py-3">
                  <ProgressBar
                    value={row.progress}
                    status={row.status}
                    label={`${row.studentName} progress in ${row.courseTitle}`}
                  />
                </td>
                <td className="px-3 py-3">
                  <EnrollmentStatusBadge status={row.status} />
                </td>
                <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">
                  {row.completedAt ? formatDay(row.completedAt) : "—"}
                </td>
                <td className="px-3 py-3 text-right">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        aria-label={`Actions for ${row.id}`}
                      >
                        <MoreHorizontal className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                      <DropdownMenuItem asChild>
                        <Link to="/admin/enrollments/$id" params={{ id: row.id }}>
                          <Eye className="size-4" />
                          View
                        </Link>
                      </DropdownMenuItem>
                      {can("enrollments.edit") ? (
                        <DropdownMenuItem onSelect={() => onAction("edit", row)}>
                          <Pencil className="size-4" />
                          Edit
                        </DropdownMenuItem>
                      ) : null}
                      {can("enrollments.complete") && canComplete(row.status) ? (
                        <DropdownMenuItem onSelect={() => onAction("complete", row)}>
                          <CircleCheck className="size-4" />
                          Mark completed
                        </DropdownMenuItem>
                      ) : null}
                      {can("enrollments.edit") && canSuspend(row.status) ? (
                        <DropdownMenuItem onSelect={() => onAction("suspend", row)}>
                          <PauseCircle className="size-4" />
                          Suspend
                        </DropdownMenuItem>
                      ) : null}
                      {can("enrollments.edit") && canActivate(row.status) ? (
                        <DropdownMenuItem onSelect={() => onAction("activate", row)}>
                          <RotateCcw className="size-4" />
                          {activateLabel(row.status)}
                        </DropdownMenuItem>
                      ) : null}
                      {can("enrollments.cancel") && canCancel(row.status) ? (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onSelect={() => onAction("cancel", row)}
                            className="text-destructive focus:text-destructive"
                          >
                            <Ban className="size-4" />
                            Cancel enrollment
                          </DropdownMenuItem>
                        </>
                      ) : null}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
