import { Link } from "@tanstack/react-router";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Copy,
  Eye,
  EyeOff,
  MoreHorizontal,
  Pencil,
  Rocket,
  Star,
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
import { useCan } from "@/hooks/useCan";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CourseRow, CourseSortKey } from "./courseTypes";
import { formatDay } from "../students/studentMeta";
import { CategoryBadge, CourseStatusBadge, CourseThumb } from "./CourseBits";
import type { CourseRowAction } from "./courseMeta";

function SortHeader({
  label,
  sortKey,
  sort,
  dir,
  onSort,
  align = "left",
}: {
  label: string;
  sortKey?: CourseSortKey;
  sort: CourseSortKey;
  dir: "asc" | "desc";
  onSort: (key: CourseSortKey) => void;
  align?: "left" | "right";
}) {
  const active = sortKey !== undefined && sort === sortKey;
  const Icon = !active ? ArrowUpDown : dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined}
      className={cn(
        "whitespace-nowrap px-2 py-3 font-semibold",
        align === "right" ? "text-right" : "text-left",
      )}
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

export function CoursesTable({
  rows,
  sort,
  dir,
  onSort,
  onAction,
}: {
  rows: CourseRow[];
  sort: CourseSortKey;
  dir: "asc" | "desc";
  onSort: (key: CourseSortKey) => void;
  onAction: (action: CourseRowAction, row: CourseRow) => void;
}) {
  const can = useCan();
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
      <div className="relative overflow-x-auto scrollbar-slim">
        <table className="w-full min-w-[980px] text-sm">
          <thead>
            <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
              <th
                scope="col"
                aria-sort={
                  sort === "title" ? (dir === "asc" ? "ascending" : "descending") : undefined
                }
                className="py-3 pl-5 pr-2 text-left font-semibold"
              >
                <button
                  type="button"
                  onClick={() => onSort("title")}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-sm uppercase outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring",
                    sort === "title" && "text-foreground",
                  )}
                >
                  Course
                  {sort !== "title" ? (
                    <ArrowUpDown className="size-3.5 opacity-50" />
                  ) : dir === "asc" ? (
                    <ArrowUp className="size-3.5" />
                  ) : (
                    <ArrowDown className="size-3.5" />
                  )}
                </button>
              </th>
              <SortHeader label="Category" sort={sort} dir={dir} onSort={onSort} />
              <SortHeader label="Instructor" sort={sort} dir={dir} onSort={onSort} />
              <SortHeader
                label="Price"
                sortKey="price"
                sort={sort}
                dir={dir}
                onSort={onSort}
                align="right"
              />
              <SortHeader
                label="Students"
                sortKey="students"
                sort={sort}
                dir={dir}
                onSort={onSort}
                align="right"
              />
              <SortHeader
                label="Enrollments"
                sortKey="enrollments"
                sort={sort}
                dir={dir}
                onSort={onSort}
                align="right"
              />
              <SortHeader label="Status" sort={sort} dir={dir} onSort={onSort} />
              <SortHeader label="Updated" sortKey="updated" sort={sort} dir={dir} onSort={onSort} />
              <th scope="col" className="w-12 px-2 py-3">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const onSale = row.salePrice !== null && row.salePrice < row.price;
              return (
                <tr
                  key={row.id}
                  className="border-b border-border/70 last:border-0 hover:bg-surface/70"
                >
                  <td className="py-3 pl-5 pr-2">
                    <div className="flex items-center gap-3">
                      <CourseThumb title={row.title} cover={row.cover} image={row.image} />
                      <div className="min-w-0 max-w-[190px]">
                        <Link
                          to="/admin/courses/$id"
                          params={{ id: row.id }}
                          className="block truncate font-medium text-foreground outline-none hover:text-primary hover:underline focus-visible:underline"
                          title={row.title}
                        >
                          {row.title}
                        </Link>
                        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <span className="font-mono">{row.code}</span>
                          {row.featured ? (
                            <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400">
                              <Star className="size-3 fill-current" />
                              Featured
                            </span>
                          ) : null}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-3">
                    <div className="max-w-[130px]">
                      <CategoryBadge name={row.categoryName} color={row.categoryColor} />
                    </div>
                  </td>
                  <td className="px-2 py-3 text-muted-foreground">
                    <div className="max-w-[120px] truncate" title={row.instructorName}>
                      {row.instructorName}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-2 py-3 text-right">
                    <p className="tabular font-medium text-foreground">
                      {formatCurrency(onSale ? row.salePrice! : row.price)}
                    </p>
                    {onSale ? (
                      <p className="tabular text-xs text-muted-foreground line-through">
                        {formatCurrency(row.price)}
                      </p>
                    ) : null}
                  </td>
                  <td className="tabular px-2 py-3 text-right font-medium text-foreground">
                    {formatNumber(row.students)}
                  </td>
                  <td className="tabular px-2 py-3 text-right text-muted-foreground">
                    {formatNumber(row.enrollments)}
                  </td>
                  <td className="px-2 py-3">
                    <CourseStatusBadge status={row.status} />
                  </td>
                  <td className="whitespace-nowrap px-2 py-3 text-muted-foreground">
                    {formatDay(row.updatedAt)}
                  </td>
                  <td className="px-2 py-3 text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          aria-label={`Actions for ${row.title}`}
                        >
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuItem asChild>
                          <Link to="/admin/courses/$id" params={{ id: row.id }}>
                            <Eye className="size-4" />
                            View
                          </Link>
                        </DropdownMenuItem>
                        {can("courses.edit") ? (
                          <DropdownMenuItem asChild>
                            <Link to="/admin/courses/$id/edit" params={{ id: row.id }}>
                              <Pencil className="size-4" />
                              Edit
                            </Link>
                          </DropdownMenuItem>
                        ) : null}
                        {can("courses.create") ? (
                          <DropdownMenuItem onSelect={() => onAction("duplicate", row)}>
                            <Copy className="size-4" />
                            Duplicate
                          </DropdownMenuItem>
                        ) : null}
                        {can("courses.edit") || can("courses.archive") || can("courses.delete") ? (
                          <DropdownMenuSeparator />
                        ) : null}
                        {can("courses.edit") && row.status !== "active" ? (
                          <DropdownMenuItem onSelect={() => onAction("activate", row)}>
                            <Rocket className="size-4" />
                            Activate
                          </DropdownMenuItem>
                        ) : null}
                        {can("courses.edit") && row.status === "active" ? (
                          <DropdownMenuItem onSelect={() => onAction("deactivate", row)}>
                            <EyeOff className="size-4" />
                            Deactivate
                          </DropdownMenuItem>
                        ) : null}
                        {can("courses.archive") && row.status !== "archived" ? (
                          <DropdownMenuItem onSelect={() => onAction("archive", row)}>
                            <Archive className="size-4" />
                            Archive
                          </DropdownMenuItem>
                        ) : null}
                        {can("courses.delete") ? (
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
