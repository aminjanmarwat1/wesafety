import { Search, X, Filter } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DEFAULT_ACTIVITY_FILTERS,
  type ActivityFilterState,
  type ActivityStatus,
  type ActivityType,
} from "./activityTypes";

interface ActivityFiltersProps {
  filters: ActivityFilterState;
  onFilterChange: (filters: ActivityFilterState) => void;
  availableUsers: string[];
}

export function ActivityFilters({ filters, onFilterChange, availableUsers }: ActivityFiltersProps) {
  const isFiltered =
    filters.search !== "" ||
    filters.type !== "all" ||
    filters.user !== "all" ||
    filters.status !== "all" ||
    filters.dateRange !== "last_30_days";

  const handleReset = () => {
    onFilterChange(DEFAULT_ACTIVITY_FILTERS);
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-card">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
        {/* Search input */}
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            placeholder="Search activities, users, IDs..."
            value={filters.search}
            onChange={(e) => onFilterChange({ ...filters, search: e.target.value })}
            className="pl-8 h-9 text-sm"
          />
        </div>

        {/* Activity Type filter */}
        <Select
          value={filters.type}
          onValueChange={(val) => onFilterChange({ ...filters, type: val as ActivityType | "all" })}
        >
          <SelectTrigger className="h-9 text-sm">
            <SelectValue placeholder="All Types" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            <SelectItem value="student">Student</SelectItem>
            <SelectItem value="course">Course</SelectItem>
            <SelectItem value="order">Order</SelectItem>
            <SelectItem value="enrollment">Enrollment</SelectItem>
            <SelectItem value="affiliate">Affiliate</SelectItem>
            <SelectItem value="referral">Referral</SelectItem>
            <SelectItem value="sales_agent">Sales Agent</SelectItem>
            <SelectItem value="commission">Commission</SelectItem>
            <SelectItem value="wallet">Wallet</SelectItem>
            <SelectItem value="payout">Payout</SelectItem>
            <SelectItem value="loyalty">Loyalty</SelectItem>
            <SelectItem value="system">System</SelectItem>
            <SelectItem value="admin">Admin</SelectItem>
          </SelectContent>
        </Select>

        {/* User filter */}
        <Select
          value={filters.user}
          onValueChange={(val) => onFilterChange({ ...filters, user: val })}
        >
          <SelectTrigger className="h-9 text-sm">
            <SelectValue placeholder="All Users" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Users</SelectItem>
            {availableUsers.map((userName) => (
              <SelectItem key={userName} value={userName}>
                {userName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Status filter */}
        <Select
          value={filters.status}
          onValueChange={(val) =>
            onFilterChange({ ...filters, status: val as ActivityStatus | "all" })
          }
        >
          <SelectTrigger className="h-9 text-sm">
            <SelectValue placeholder="All Statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            <SelectItem value="success">Success</SelectItem>
            <SelectItem value="completed">Completed</SelectItem>
            <SelectItem value="approved">Approved</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="failed">Failed</SelectItem>
          </SelectContent>
        </Select>

        {/* Date Range filter */}
        <div className="flex items-center gap-2">
          <Select
            value={filters.dateRange}
            onValueChange={(val) => onFilterChange({ ...filters, dateRange: val })}
          >
            <SelectTrigger className="h-9 text-sm flex-1">
              <SelectValue placeholder="Date Range" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="today">Today</SelectItem>
              <SelectItem value="yesterday">Yesterday</SelectItem>
              <SelectItem value="last_7_days">Last 7 days</SelectItem>
              <SelectItem value="last_30_days">Last 30 days</SelectItem>
              <SelectItem value="this_month">This Month</SelectItem>
            </SelectContent>
          </Select>

          {isFiltered && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleReset}
              className="h-9 px-2 text-xs text-muted-foreground hover:text-foreground shrink-0"
              title="Reset filters"
            >
              <X className="size-4 mr-1" />
              Reset
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
