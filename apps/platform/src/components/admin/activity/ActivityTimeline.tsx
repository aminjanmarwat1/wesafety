import { ChevronRight } from "lucide-react";
import { StatusBadge } from "@/components/common/StatusBadge";
import { formatCurrency, initials } from "@/lib/format";
import type { AdminActivity } from "@/components/admin/activity/activityTypes";
import { ActivityIcon, ActivityTypeBadge, ImportantFlag } from "./ActivityBadges";
import { dayHeading, formatActivityTime, formatRelative } from "./activityMeta";

function groupByDay(items: AdminActivity[]) {
  const groups: { heading: string; items: AdminActivity[] }[] = [];
  for (const item of items) {
    const heading = dayHeading(item.occurredAt);
    const last = groups[groups.length - 1];
    if (last?.heading === heading) last.items.push(item);
    else groups.push({ heading, items: [item] });
  }
  return groups;
}

function TimelineItem({
  activity,
  isLast,
  onSelect,
}: {
  activity: AdminActivity;
  isLast: boolean;
  onSelect: (activity: AdminActivity) => void;
}) {
  return (
    <li className="group relative flex gap-4">
      {!isLast ? (
        <span className="absolute bottom-0 left-5 top-11 w-px bg-border" aria-hidden="true" />
      ) : null}
      <span className="relative z-10">
        <ActivityIcon activity={activity} />
      </span>

      <button
        type="button"
        onClick={() => onSelect(activity)}
        className="mb-3 min-w-0 flex-1 rounded-xl border border-border bg-card p-4 text-left shadow-card outline-none transition-all duration-200 hover:border-primary/40 hover:shadow-elevated focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-foreground group-hover:text-primary">
              {activity.action}
            </span>
            <ActivityTypeBadge type={activity.type} />
            {activity.important ? <ImportantFlag /> : null}
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <StatusBadge status={activity.status} />
            <time
              dateTime={activity.occurredAt}
              title={formatActivityTime(activity.occurredAt)}
              className="whitespace-nowrap text-xs font-medium text-muted-foreground"
            >
              {formatRelative(activity.occurredAt)}
            </time>
          </span>
        </span>

        <span className="mt-1.5 block text-sm leading-relaxed text-muted-foreground">
          {activity.description}
        </span>

        <span className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border/60 pt-3 text-xs text-muted-foreground">
          <span className="flex min-w-0 items-center gap-2">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-secondary text-[10px] font-semibold text-secondary-foreground">
              {initials(activity.actor.name)}
            </span>
            <span className="truncate">
              <span className="font-medium text-foreground">{activity.actor.name}</span> ·{" "}
              {activity.actor.role}
            </span>
          </span>
          <span className="min-w-0 truncate">
            {activity.record.kind}{" "}
            <span className="font-mono font-medium text-foreground">{activity.record.id}</span>
          </span>
          <span className="hidden md:inline">{formatActivityTime(activity.occurredAt)}</span>
          {activity.amount !== undefined ? (
            <span className="font-semibold text-foreground">{formatCurrency(activity.amount)}</span>
          ) : null}
          <span className="ml-auto inline-flex items-center gap-0.5 font-medium text-primary opacity-80 group-hover:opacity-100">
            Details
            <ChevronRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
          </span>
        </span>
      </button>
    </li>
  );
}

export function ActivityTimeline({
  items,
  onSelect,
}: {
  items: AdminActivity[];
  onSelect: (activity: AdminActivity) => void;
}) {
  return (
    <div className="space-y-6">
      {groupByDay(items).map((group) => (
        <section key={group.heading} aria-label={group.heading}>
          <h3 className="mb-3 flex items-center gap-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {group.heading}
            <span className="h-px flex-1 bg-border" />
            <span className="font-medium normal-case tracking-normal">
              {group.items.length} {group.items.length === 1 ? "event" : "events"}
            </span>
          </h3>
          <ol>
            {group.items.map((activity, index) => (
              <TimelineItem
                key={activity.id}
                activity={activity}
                isLast={index === group.items.length - 1}
                onSelect={onSelect}
              />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
