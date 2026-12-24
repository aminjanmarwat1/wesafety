import type { KeyboardEvent } from "react";
import { StatusBadge } from "@/components/common/StatusBadge";
import type { AdminActivity } from "@/components/admin/activity/activityTypes";
import { ActivityIcon, ActivityTypeBadge, ImportantFlag } from "./ActivityBadges";
import { formatActivityTime, formatRelative } from "./activityMeta";

export function ActivityTable({
  items,
  onSelect,
}: {
  items: AdminActivity[];
  onSelect: (activity: AdminActivity) => void;
}) {
  function handleKeyDown(event: KeyboardEvent<HTMLTableRowElement>, activity: AdminActivity) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(activity);
    }
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
      <div className="relative overflow-x-auto scrollbar-slim">
        <table className="w-full min-w-[920px] text-sm">
          <thead>
            <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
              <th scope="col" className="px-5 py-3 text-left font-semibold">
                Activity
              </th>
              <th scope="col" className="px-4 py-3 text-left font-semibold">
                Type
              </th>
              <th scope="col" className="px-4 py-3 text-left font-semibold">
                User
              </th>
              <th scope="col" className="px-4 py-3 text-left font-semibold">
                Related record
              </th>
              <th scope="col" className="px-4 py-3 text-left font-semibold">
                Status
              </th>
              <th scope="col" className="px-5 py-3 text-right font-semibold">
                Time
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((activity) => (
              <tr
                key={activity.id}
                tabIndex={0}
                aria-label={`${activity.action} — open details`}
                onClick={() => onSelect(activity)}
                onKeyDown={(event) => handleKeyDown(event, activity)}
                className="cursor-pointer border-b border-border/70 outline-none last:border-0 hover:bg-surface/70 focus-visible:bg-surface focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <td className="px-5 py-3">
                  <div className="flex items-center gap-3">
                    <ActivityIcon activity={activity} size="sm" />
                    <div className="min-w-0 max-w-[340px]">
                      <p className="flex items-center gap-2 font-medium text-foreground">
                        <span className="truncate">{activity.action}</span>
                        {activity.important ? <ImportantFlag /> : null}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {activity.description}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <ActivityTypeBadge type={activity.type} />
                </td>
                <td className="px-4 py-3">
                  <p className="whitespace-nowrap font-medium text-foreground">
                    {activity.actor.name}
                  </p>
                  <p className="text-xs text-muted-foreground">{activity.actor.role}</p>
                </td>
                <td className="px-4 py-3">
                  <p className="font-mono text-xs font-medium text-foreground">
                    {activity.record.id}
                  </p>
                  <p className="max-w-[180px] truncate text-xs text-muted-foreground">
                    {activity.record.kind}
                  </p>
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={activity.status} />
                </td>
                <td className="whitespace-nowrap px-5 py-3 text-right">
                  <p className="text-xs font-medium text-foreground">
                    {formatRelative(activity.occurredAt)}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {formatActivityTime(activity.occurredAt)}
                  </p>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
