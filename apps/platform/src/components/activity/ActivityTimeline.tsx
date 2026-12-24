import { ActivityTimelineItem } from "./ActivityTimelineItem";
import { EmptyState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import type { ActivityRecord, DateGroup } from "./activityTypes";

interface ActivityTimelineProps {
  activities: ActivityRecord[];
  onSelectActivity: (activity: ActivityRecord) => void;
  onResetFilters?: () => void;
}

const DATE_GROUP_TITLES: Record<DateGroup, string> = {
  today: "Today",
  yesterday: "Yesterday",
  earlier_this_week: "Earlier",
};

export function ActivityTimeline({
  activities,
  onSelectActivity,
  onResetFilters,
}: ActivityTimelineProps) {
  if (activities.length === 0) {
    return (
      <EmptyState
        title="No activity events found"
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

  // Group activities preserving order
  const groups: { key: DateGroup; label: string; items: ActivityRecord[] }[] = [
    { key: "today", label: DATE_GROUP_TITLES.today, items: [] },
    { key: "yesterday", label: DATE_GROUP_TITLES.yesterday, items: [] },
    { key: "earlier_this_week", label: DATE_GROUP_TITLES.earlier_this_week, items: [] },
  ];

  activities.forEach((act) => {
    const group = groups.find((g) => g.key === act.dateGroup);
    if (group) {
      group.items.push(act);
    } else {
      // Fallback to earlier_this_week
      groups.find((g) => g.key === "earlier_this_week")?.items.push(act);
    }
  });

  const nonEmptyGroups = groups.filter((g) => g.items.length > 0);

  return (
    <div className="space-y-8">
      {nonEmptyGroups.map((group) => (
        <div key={group.key} className="space-y-4">
          {/* Section header badge */}
          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold tracking-wider uppercase text-muted-foreground bg-muted/60 px-2.5 py-1 rounded-md border border-border/80">
              {group.label}
            </span>
            <div className="flex-1 h-px bg-border/80" />
            <span className="text-xs text-muted-foreground font-medium">
              {group.items.length} {group.items.length === 1 ? "event" : "events"}
            </span>
          </div>

          {/* Timeline items in group */}
          <div className="pl-1 sm:pl-2">
            {group.items.map((activity, idx) => (
              <ActivityTimelineItem
                key={activity.id}
                activity={activity}
                isLast={idx === group.items.length - 1}
                onSelect={onSelectActivity}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
