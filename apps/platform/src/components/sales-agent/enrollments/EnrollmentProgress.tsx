import { cn } from "@/lib/utils";
import type { EnrollmentRow } from "@/api/sales";

/** Learning metrics require a documented LMS response, which is not available yet. */
export function EnrollmentProgress({
  row,
  size = "sm",
}: {
  row: Pick<EnrollmentRow, "course" | "stage" | "day" | "days" | "startsAt" | "payment">;
  size?: "sm" | "lg";
}) {
  const note = row.payment === "pending" ? "Awaiting payment" : "LMS progress not verified";
  return (
    <div className={cn("min-w-0", size === "lg" ? "w-full" : "w-36")}>
      <p className={cn("font-medium", size === "lg" ? "text-sm" : "text-xs")}>
        Learning progress unavailable
      </p>
      <p className={cn("mt-1 text-muted-foreground", size === "lg" ? "text-xs" : "text-[11px]")}>
        {note}
      </p>
    </div>
  );
}
