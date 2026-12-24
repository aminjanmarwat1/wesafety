import { Calendar, RotateCcw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type StudentFilterState = {
  search: string;
  /** Account status, or "completed" for students who finished a course. */
  status: string;
  /** Course code (from the database) or "all". */
  course: string;
  /** Group code, "none" or "all". */
  group: string;
  enrollment: string;
  dateRange: string;
};

interface StudentFiltersProps {
  filters: StudentFilterState;
  onChange: (filters: StudentFilterState) => void;
  onReset: () => void;
  courses: { id: string; title: string }[];
  groups: { id: string; name: string }[];
}

export function StudentFilters({
  filters,
  onChange,
  onReset,
  courses,
  groups,
}: StudentFiltersProps) {
  const hasActiveFilters =
    filters.search ||
    filters.status !== "all" ||
    filters.course !== "all" ||
    filters.group !== "all" ||
    filters.enrollment !== "all" ||
    filters.dateRange !== "all";

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-card">
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        {/* Search input */}
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by student name, ID, email, or phone…"
            aria-label="Search students"
            value={filters.search}
            onChange={(e) => onChange({ ...filters, search: e.target.value })}
            className="h-9.5 pl-9 pr-4 bg-surface/50 text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Status Filter */}
          <Select
            value={filters.status}
            onValueChange={(val) => onChange({ ...filters, status: val })}
          >
            <SelectTrigger className="h-9.5 w-[140px] text-xs font-medium" aria-label="Status">
              <SelectValue placeholder="Status: All" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="inactive">Inactive</SelectItem>
              <SelectItem value="suspended">Suspended</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
            </SelectContent>
          </Select>

          {/* Course Filter */}
          <Select
            value={filters.course}
            onValueChange={(val) => onChange({ ...filters, course: val })}
          >
            <SelectTrigger className="h-9.5 w-[170px] text-xs font-medium" aria-label="Course">
              <SelectValue placeholder="Course: All" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Courses</SelectItem>
              {courses.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Group Filter */}
          <Select
            value={filters.group}
            onValueChange={(val) => onChange({ ...filters, group: val })}
          >
            <SelectTrigger className="h-9.5 w-[170px] text-xs font-medium" aria-label="Group">
              <SelectValue placeholder="Group: All" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Groups</SelectItem>
              <SelectItem value="none">No group</SelectItem>
              {groups.map((g) => (
                <SelectItem key={g.id} value={g.id}>
                  {g.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Enrollment Count Filter */}
          <Select
            value={filters.enrollment}
            onValueChange={(val) => onChange({ ...filters, enrollment: val })}
          >
            <SelectTrigger className="h-9.5 w-[145px] text-xs font-medium" aria-label="Enrollments">
              <SelectValue placeholder="Enrollments: All" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Enrollments</SelectItem>
              <SelectItem value="0">No courses</SelectItem>
              <SelectItem value="1">1 Course</SelectItem>
              <SelectItem value="2">2 Courses</SelectItem>
              <SelectItem value="3+">3+ Courses</SelectItem>
            </SelectContent>
          </Select>

          {/* Date Filter */}
          <Select
            value={filters.dateRange}
            onValueChange={(val) => onChange({ ...filters, dateRange: val })}
          >
            <SelectTrigger
              className="h-9.5 w-[140px] text-xs font-medium"
              aria-label="Registration date"
            >
              <Calendar className="mr-1.5 size-3.5 text-muted-foreground" />
              <SelectValue placeholder="All Time" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Dates</SelectItem>
              <SelectItem value="this_month">This Month</SelectItem>
              <SelectItem value="last_30_days">Last 30 Days</SelectItem>
              <SelectItem value="this_year">This Year</SelectItem>
            </SelectContent>
          </Select>

          {/* Reset Filters */}
          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onReset}
              className="h-9.5 px-2.5 text-xs text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="mr-1.5 size-3.5" />
              Reset
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
