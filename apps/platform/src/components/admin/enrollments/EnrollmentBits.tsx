import { cn } from "@/lib/utils";
import type { EnrollmentStatus } from "./enrollmentTypes";
import { ENROLLMENT_STATUS_META } from "./enrollmentMeta";

export function EnrollmentStatusBadge({ status }: { status: EnrollmentStatus }) {
  const meta = ENROLLMENT_STATUS_META[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium",
        meta.className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", meta.dot)} />
      {meta.label}
    </span>
  );
}

/** Accessible progress bar, coloured by enrollment status. */
export function ProgressBar({
  value,
  status,
  label,
  size = "sm",
  showValue = true,
}: {
  value: number;
  status: EnrollmentStatus;
  label: string;
  size?: "sm" | "lg";
  showValue?: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={100}
        className={cn(
          "flex-1 overflow-hidden rounded-full bg-muted",
          size === "lg" ? "h-3" : "h-1.5",
        )}
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-500",
            ENROLLMENT_STATUS_META[status].bar,
          )}
          style={{ width: `${value}%` }}
        />
      </div>
      {showValue ? (
        <span
          className={cn(
            "tabular shrink-0 text-right font-medium text-muted-foreground",
            size === "lg" ? "w-12 text-sm" : "w-9 text-xs",
          )}
        >
          {value}%
        </span>
      ) : null}
    </div>
  );
}
