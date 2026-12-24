import { ExternalLink, ChevronRight } from "lucide-react";
import { formatCurrency } from "@/lib/format";
import type { ActivityRecord } from "./activityTypes";
import {
  getActivityIcon,
  getActivityTypeBadge,
  getActivityStatusBadge,
  getActivityIconContainerClass,
} from "./activityIcons";

interface ActivityTimelineItemProps {
  activity: ActivityRecord;
  isLast: boolean;
  onSelect: (activity: ActivityRecord) => void;
}

export function ActivityTimelineItem({ activity, isLast, onSelect }: ActivityTimelineItemProps) {
  return (
    <div className="relative flex gap-4 group">
      {/* Vertical line connector */}
      {!isLast && (
        <div className="absolute left-5 top-10 bottom-0 w-px bg-border group-last:hidden" />
      )}

      {/* Icon node */}
      <div
        className={`relative z-10 grid size-10 shrink-0 place-items-center rounded-xl border shadow-sm transition-transform duration-150 group-hover:scale-105 ${getActivityIconContainerClass(
          activity.severity,
        )}`}
      >
        {getActivityIcon(activity.type, "size-4")}
      </div>

      {/* Content card */}
      <div
        onClick={() => onSelect(activity)}
        className="flex-1 min-w-0 mb-4 rounded-xl border border-border bg-card p-4 shadow-card hover:shadow-elevated transition-all duration-200 cursor-pointer group-hover:border-primary/40"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <h4 className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors">
              {activity.action}
            </h4>
            {getActivityTypeBadge(activity.type)}
            {getActivityStatusBadge(activity.status)}
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground shrink-0">
            <span className="font-medium text-foreground/80">{activity.relativeTime}</span>
            <span>•</span>
            <span className="hidden sm:inline">{activity.timestamp}</span>
          </div>
        </div>

        <p className="mt-1.5 text-xs sm:text-sm text-muted-foreground leading-relaxed">
          {activity.description}
        </p>

        <div className="mt-3 pt-3 border-t border-border/60 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-3 text-muted-foreground">
            <span>
              By <strong className="font-medium text-foreground">{activity.user}</strong>{" "}
              <span className="text-[11px] text-muted-foreground/80">({activity.role})</span>
            </span>
            <span>•</span>
            <span>
              Target:{" "}
              <span className="font-mono font-medium text-foreground">
                {activity.entityType} ({activity.entityId})
              </span>
            </span>
            {activity.amount !== undefined && (
              <>
                <span>•</span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {formatCurrency(activity.amount)}
                </span>
              </>
            )}
          </div>

          <div className="inline-flex items-center gap-1 text-primary font-medium text-xs opacity-80 group-hover:opacity-100 transition-opacity">
            <span>Details</span>
            <ChevronRight className="size-3.5 group-hover:translate-x-0.5 transition-transform" />
          </div>
        </div>
      </div>
    </div>
  );
}
