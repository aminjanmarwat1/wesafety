import { cn } from "@/lib/utils";
import type { AdminActivity, AdminActivityType } from "@/components/admin/activity/activityTypes";
import { ACTIVITY_TYPES } from "./activityMeta";

export function ActivityTypeBadge({ type }: { type: AdminActivityType }) {
  const meta = ACTIVITY_TYPES[type];
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium tracking-tight",
        meta.badge,
      )}
    >
      {meta.label}
    </span>
  );
}

/** Icon tile tinted by outcome: failed → red, important → amber, otherwise brand. */
export function ActivityIcon({
  activity,
  size = "md",
}: {
  activity: AdminActivity;
  size?: "sm" | "md" | "lg";
}) {
  const Icon = ACTIVITY_TYPES[activity.type].icon;
  const tone =
    activity.status === "failed"
      ? "bg-destructive-soft text-destructive border-destructive/20"
      : activity.important
        ? "bg-warning-soft text-warning-foreground border-warning/25"
        : "bg-primary-soft text-primary border-primary/20";
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-xl border",
        { sm: "size-8 rounded-lg", md: "size-10", lg: "size-11" }[size],
        tone,
      )}
    >
      <Icon className={size === "lg" ? "size-5" : "size-4"} />
    </span>
  );
}

export function ImportantFlag() {
  return (
    <span className="inline-flex items-center rounded-full border border-warning/25 bg-warning-soft px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-warning-foreground">
      Important
    </span>
  );
}
