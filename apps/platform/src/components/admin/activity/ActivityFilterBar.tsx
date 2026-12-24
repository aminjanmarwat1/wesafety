import { RotateCcw, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type {
  AdminActivityStatus,
  AdminActivityType,
} from "@/components/admin/activity/activityTypes";
import type { DashboardRange } from "@/services/adminDashboardApi";
import { DashboardRangeFilter } from "../dashboard/DashboardRangeFilter";
import { ACTIVITY_TYPES } from "./activityMeta";

export interface ActivityFilterValues {
  search: string;
  type: AdminActivityType | "all";
  user: string;
  status: AdminActivityStatus | "all";
  range: DashboardRange;
}

const STATUSES: { value: AdminActivityStatus; label: string }[] = [
  { value: "completed", label: "Completed" },
  { value: "pending", label: "Pending" },
  { value: "failed", label: "Failed" },
];

export function ActivityFilterBar({
  values,
  users,
  onSearchChange,
  onChange,
  onReset,
  canReset,
}: {
  values: ActivityFilterValues;
  users: string[];
  onSearchChange: (search: string) => void;
  onChange: (patch: Partial<Omit<ActivityFilterValues, "search">>) => void;
  onReset: () => void;
  canReset: boolean;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-card xl:flex-row xl:items-center">
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={values.search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Search activity, user or record ID…"
          aria-label="Search activity"
          className="h-9 bg-surface pl-9 pr-9"
        />
        {values.search ? (
          <button
            type="button"
            onClick={() => onSearchChange("")}
            aria-label="Clear search"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 xl:flex xl:items-center">
        <Select
          value={values.type}
          onValueChange={(type) => onChange({ type: type as ActivityFilterValues["type"] })}
        >
          <SelectTrigger className="h-9 text-xs xl:w-[150px]" aria-label="Activity type">
            <SelectValue placeholder="Activity type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            {Object.entries(ACTIVITY_TYPES).map(([value, meta]) => (
              <SelectItem key={value} value={value}>
                {meta.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={values.user} onValueChange={(user) => onChange({ user })}>
          <SelectTrigger className="h-9 text-xs xl:w-[170px]" aria-label="User">
            <SelectValue placeholder="User" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All users</SelectItem>
            {users.map((user) => (
              <SelectItem key={user} value={user}>
                {user}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={values.status}
          onValueChange={(status) => onChange({ status: status as ActivityFilterValues["status"] })}
        >
          <SelectTrigger className="h-9 text-xs xl:w-[140px]" aria-label="Status">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {STATUSES.map((status) => (
              <SelectItem key={status.value} value={status.value}>
                {status.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <DashboardRangeFilter value={values.range} onChange={(range) => onChange({ range })} />
        {canReset ? (
          <Button variant="ghost" size="sm" className="h-9 text-muted-foreground" onClick={onReset}>
            <RotateCcw className="size-3.5" />
            Reset
          </Button>
        ) : null}
      </div>
    </div>
  );
}
