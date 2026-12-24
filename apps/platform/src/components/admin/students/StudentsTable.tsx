import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Eye,
  FolderInput,
  GraduationCap,
  MoreHorizontal,
  Pencil,
  Power,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { StatusBadge } from "@/components/common/StatusBadge";
import { cn } from "@/lib/utils";
import type { SortKey, StudentGroup, StudentRow } from "@/services/adminStudentsApi";
import { SelectCheckbox } from "../common/SelectCheckbox";
import { GroupBadge, StudentAvatar } from "./StudentBits";
import { COLUMNS, formatDay, groupById, type ColumnKey, type RowAction } from "./studentMeta";

function SortHeader({
  label,
  sortKey,
  sort,
  dir,
  onSort,
  className,
}: {
  label: string;
  sortKey: SortKey | undefined;
  sort: SortKey;
  dir: "asc" | "desc";
  onSort: (key: SortKey) => void;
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

export function StudentsTable({
  rows,
  groups,
  visible,
  sort,
  dir,
  selected,
  onSort,
  onToggleRow,
  onTogglePage,
  onAction,
  can = () => true,
}: {
  /** UI visibility only — the API enforces every permission. */
  can?: (permission: string) => boolean;
  rows: StudentRow[];
  groups: StudentGroup[] | undefined;
  visible: Set<ColumnKey>;
  sort: SortKey;
  dir: "asc" | "desc";
  selected: Set<string>;
  onSort: (key: SortKey) => void;
  onToggleRow: (id: string, checked: boolean) => void;
  onTogglePage: (checked: boolean) => void;
  onAction: (action: RowAction, row: StudentRow) => void;
}) {
  const selectedOnPage = rows.filter((row) => selected.has(row.id)).length;
  const pageState =
    selectedOnPage === 0 ? false : selectedOnPage === rows.length ? true : "indeterminate";
  const show = (key: ColumnKey) => visible.has(key);

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
      {/* `relative` keeps the header's sr-only label inside the scroll area on narrow screens. */}
      <div className="relative overflow-x-auto scrollbar-slim">
        <table className="w-full min-w-[860px] text-sm">
          <thead>
            <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
              <th scope="col" className="w-10 py-3 pl-5 pr-2">
                <SelectCheckbox
                  checked={pageState}
                  onCheckedChange={onTogglePage}
                  label="Select all on this page"
                />
              </th>
              <SortHeader
                label="Student"
                sortKey="name"
                sort={sort}
                dir={dir}
                onSort={onSort}
                className="pl-2"
              />
              {COLUMNS.filter((column) => show(column.key)).map((column) => (
                <SortHeader
                  key={column.key}
                  label={column.label}
                  sortKey={column.sort}
                  sort={sort}
                  dir={dir}
                  onSort={onSort}
                />
              ))}
              <th scope="col" className="w-12 px-3 py-3 text-right font-semibold">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const isSelected = selected.has(row.id);
              return (
                <tr
                  key={row.id}
                  aria-selected={isSelected}
                  className={cn(
                    "border-b border-border/70 last:border-0 hover:bg-surface/70",
                    isSelected && "bg-primary-soft/40 hover:bg-primary-soft/60",
                  )}
                >
                  <td className="py-3 pl-5 pr-2">
                    <SelectCheckbox
                      checked={isSelected}
                      onCheckedChange={(checked) => onToggleRow(row.id, checked)}
                      label={`Select ${row.name}`}
                    />
                  </td>
                  <td className="py-3 pl-2 pr-4">
                    <div className="flex items-center gap-3">
                      <StudentAvatar id={row.id} name={row.name} size="sm" />
                      <div className="min-w-0">
                        <Link
                          to="/admin/students/$id"
                          params={{ id: row.id }}
                          className="block truncate font-medium text-foreground outline-none hover:text-primary hover:underline focus-visible:underline"
                        >
                          {row.name}
                        </Link>
                        <p className="truncate text-xs text-muted-foreground">{row.city}</p>
                      </div>
                    </div>
                  </td>
                  {show("id") ? (
                    <td className="whitespace-nowrap px-3 py-3 font-mono text-xs text-muted-foreground">
                      {row.id}
                    </td>
                  ) : null}
                  {show("email") ? (
                    <td className="px-3 py-3 text-muted-foreground">
                      {/* Table cells ignore max-width, so truncate on an inner block. */}
                      <div className="max-w-[160px] truncate" title={row.email}>
                        {row.email}
                      </div>
                    </td>
                  ) : null}
                  {show("phone") ? (
                    <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">
                      {row.phone}
                    </td>
                  ) : null}
                  {show("courses") ? (
                    <td className="px-3 py-3" title={row.courseTitles.join("\n") || undefined}>
                      {row.courseTitles.length === 0 ? (
                        <span className="text-xs text-muted-foreground">None</span>
                      ) : (
                        <div className="min-w-0 max-w-[160px]">
                          <p className="font-medium text-foreground">
                            {row.courseTitles.length}{" "}
                            {row.courseTitles.length === 1 ? "course" : "courses"}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {row.courseTitles[0]}
                          </p>
                        </div>
                      )}
                    </td>
                  ) : null}
                  {show("enrollment") ? (
                    <td className="px-3 py-3">
                      {row.enrollmentStatus && row.enrollmentStatus !== "none" ? (
                        <StatusBadge status={row.enrollmentStatus} />
                      ) : (
                        <span className="text-xs text-muted-foreground">Not enrolled</span>
                      )}
                    </td>
                  ) : null}
                  {show("group") ? (
                    <td className="max-w-[200px] px-3 py-3">
                      <GroupBadge group={groupById(groups, row.groupId)} />
                    </td>
                  ) : null}
                  {show("status") ? (
                    <td className="px-3 py-3">
                      <StatusBadge status={row.status} />
                    </td>
                  ) : null}
                  {show("joined") ? (
                    <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">
                      {formatDay(row.joinedAt)}
                    </td>
                  ) : null}
                  <td className="px-3 py-3 text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          aria-label={`Actions for ${row.name}`}
                        >
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuItem asChild>
                          <Link to="/admin/students/$id" params={{ id: row.id }}>
                            <Eye className="size-4" />
                            View
                          </Link>
                        </DropdownMenuItem>
                        {can("students.edit") ? (
                          <DropdownMenuItem asChild>
                            <Link to="/admin/students/$id/edit" params={{ id: row.id }}>
                              <Pencil className="size-4" />
                              Edit
                            </Link>
                          </DropdownMenuItem>
                        ) : null}
                        {can("enrollments.create") ? (
                          <DropdownMenuItem onSelect={() => onAction("enroll", row)}>
                            <GraduationCap className="size-4" />
                            Enroll
                          </DropdownMenuItem>
                        ) : null}
                        {can("students.groups") ? (
                          <DropdownMenuItem onSelect={() => onAction("group", row)}>
                            <FolderInput className="size-4" />
                            Assign group
                          </DropdownMenuItem>
                        ) : null}
                        {can("students.edit") || can("students.delete") ? (
                          <DropdownMenuSeparator />
                        ) : null}
                        {can("students.edit") ? (
                          <DropdownMenuItem onSelect={() => onAction("toggleStatus", row)}>
                            <Power className="size-4" />
                            {row.status === "active" ? "Deactivate" : "Activate"}
                          </DropdownMenuItem>
                        ) : null}
                        {can("students.delete") ? (
                          <DropdownMenuItem
                            onSelect={() => onAction("delete", row)}
                            className="text-destructive focus:text-destructive"
                          >
                            <Trash2 className="size-4" />
                            Delete
                          </DropdownMenuItem>
                        ) : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
