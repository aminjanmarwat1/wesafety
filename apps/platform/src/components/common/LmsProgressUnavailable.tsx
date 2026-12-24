import { cn } from "@/lib/utils";

/**
 * Learning progress belongs to the external LMS, which has no documented progress response yet.
 * The local enrollment percentage is not provider-confirmed, so it is never shown as progress.
 */
export function LmsProgressUnavailable({
  className,
  size = "sm",
}: {
  className?: string | undefined;
  size?: "sm" | "lg";
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <p className={cn("font-medium", size === "lg" ? "text-sm" : "text-xs")}>
        Learning progress unavailable
      </p>
      <p className={cn("text-muted-foreground", size === "lg" ? "text-xs" : "text-[11px]")}>
        LMS progress not verified
      </p>
    </div>
  );
}
