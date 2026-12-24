import { useState, useMemo } from "react";
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  ExternalLink,
  MoreHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/common/states";
import { formatCurrency } from "@/lib/format";
import type { ActivityRecord } from "./activityTypes";
import {
  getActivityIcon,
  getActivityTypeBadge,
  getActivityStatusBadge,
  getActivityIconContainerClass,
} from "./activityIcons";

interface ActivityTableProps {
  activities: ActivityRecord[];
  onSelectActivity: (activity: ActivityRecord) => void;
  onResetFilters?: () => void;
}

export function ActivityTable({
  activities,
  onSelectActivity,
  onResetFilters,
}: ActivityTableProps) {
  const [sortAsc, setSortAsc] = useState(false); // Default newest first
  const [page, setPage] = useState(1);
  const pageSize = 10;

  // Sorted list
  const sortedActivities = useMemo(() => {
    return [...activities].sort((a, b) => {
      // Activity IDs are sequential (ACT-109284 is newer than ACT-109255)
      const numA = parseInt(a.id.replace(/\D/g, ""), 10);
      const numB = parseInt(b.id.replace(/\D/g, ""), 10);
      return sortAsc ? numA - numB : numB - numA;
    });
  }, [activities, sortAsc]);

  // Paginated list
  const totalPages = Math.max(1, Math.ceil(sortedActivities.length / pageSize));
  const paginatedActivities = useMemo(() => {
    const start = (page - 1) * pageSize;
    return sortedActivities.slice(start, start + pageSize);
  }, [sortedActivities, page, pageSize]);

  const handlePageChange = (newPage: number) => {
    if (newPage >= 1 && newPage <= totalPages) {
      setPage(newPage);
    }
  };

  if (activities.length === 0) {
    return (
      <EmptyState
        title="No activity records found"
        description="Try adjusting your search terms or filter selections to find what you're looking for."
        action={
          onResetFilters ? (
            <Button variant="outline" size="sm" onClick={onResetFilters}>
              Clear filters
            </Button>
          ) : undefined
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Table Card */}
      <div className="rounded-xl border border-border bg-card shadow-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/40 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3 min-w-[150px]">
                  <button
                    type="button"
                    onClick={() => setSortAsc(!sortAsc)}
                    className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors"
                  >
                    <span>Time</span>
                    <ArrowUpDown className="size-3" />
                  </button>
                </th>
                <th className="px-4 py-3 min-w-[280px]">Activity</th>
                <th className="px-4 py-3 min-w-[110px]">Type</th>
                <th className="px-4 py-3 min-w-[160px]">Performed By</th>
                <th className="px-4 py-3 min-w-[160px]">Related Record</th>
                <th className="px-4 py-3 min-w-[110px]">Status</th>
                <th className="px-4 py-3 text-right min-w-[80px]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {paginatedActivities.map((act) => (
                <tr
                  key={act.id}
                  className="hover:bg-muted/30 transition-colors group cursor-pointer"
                  onClick={() => onSelectActivity(act)}
                >
                  {/* Time */}
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <div className="text-xs font-medium text-foreground">{act.relativeTime}</div>
                    <div className="text-[11px] text-muted-foreground mt-0.5 font-mono">
                      {act.timestamp}
                    </div>
                  </td>

                  {/* Activity title & description */}
                  <td className="px-4 py-3.5">
                    <div className="flex items-start gap-2.5">
                      <div
                        className={`grid size-7 shrink-0 place-items-center rounded-lg border mt-0.5 ${getActivityIconContainerClass(
                          act.severity,
                        )}`}
                      >
                        {getActivityIcon(act.type, "size-3.5")}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors line-clamp-1">
                          {act.action}
                        </p>
                        <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">
                          {act.description}
                        </p>
                      </div>
                    </div>
                  </td>

                  {/* Type Badge */}
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    {getActivityTypeBadge(act.type)}
                  </td>

                  {/* Performed By */}
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <div className="text-sm font-medium text-foreground">{act.user}</div>
                    <div className="text-xs text-muted-foreground">{act.role}</div>
                  </td>

                  {/* Related Record */}
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <div className="text-xs font-medium text-foreground">{act.entityType}</div>
                    <div className="text-[11px] font-mono text-muted-foreground">
                      {act.entityId}
                    </div>
                  </td>

                  {/* Status */}
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    {getActivityStatusBadge(act.status)}
                  </td>

                  {/* Actions */}
                  <td
                    className="px-4 py-3.5 text-right whitespace-nowrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8 text-muted-foreground hover:text-foreground"
                        >
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuItem
                          onClick={() => onSelectActivity(act)}
                          className="cursor-pointer gap-2"
                        >
                          <Eye className="size-4" />
                          <span>View Details</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => {
                            if (act.type === "student") {
                              window.location.href = "/students";
                            } else {
                              onSelectActivity(act);
                            }
                          }}
                          className="cursor-pointer gap-2"
                        >
                          <ExternalLink className="size-4" />
                          <span>View Related Record</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-border px-4 py-3 bg-muted/10">
          <div className="text-xs text-muted-foreground">
            Showing <span className="font-medium text-foreground">{(page - 1) * pageSize + 1}</span>{" "}
            to{" "}
            <span className="font-medium text-foreground">
              {Math.min(page * pageSize, sortedActivities.length)}
            </span>{" "}
            of <span className="font-medium text-foreground">{sortedActivities.length}</span>{" "}
            activities
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => handlePageChange(page - 1)}
              disabled={page <= 1}
              className="h-8 px-2.5 text-xs"
            >
              <ChevronLeft className="size-3.5 mr-1" />
              Previous
            </Button>
            <div className="text-xs font-medium px-2">
              Page {page} of {totalPages}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handlePageChange(page + 1)}
              disabled={page >= totalPages}
              className="h-8 px-2.5 text-xs"
            >
              Next
              <ChevronRight className="size-3.5 ml-1" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
