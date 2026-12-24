import { cn } from "@/lib/utils";

export function ProgressBar({
  value,
  className,
  label,
}: {
  value: number;
  className?: string;
  label: string;
}) {
  return (
    <div
      className={cn("h-2 overflow-hidden rounded-full bg-primary-light", className)}
      role="progressbar"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={cn(
          "h-full rounded-full transition-[width] duration-500",
          value >= 100 ? "bg-success" : "bg-primary",
        )}
        style={{ width: `${value}%` }}
      />
    </div>
  );
}
