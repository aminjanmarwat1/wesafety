import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { formatPercent } from "@/lib/format";

/**
 * Minimal metric block: small label, large figure, tiny trend. Unboxed — a
 * hairline rule on top separates it, so a row of them reads as one strip.
 * `invertTrend` is for metrics where going up is bad (e.g. pending enrollments).
 */
export function AdminKpiCard({
  label,
  value,
  change,
  hint,
  icon,
  invertTrend = false,
  loading = false,
  error = false,
}: {
  label: string;
  value: string;
  change?: number | null | undefined;
  hint: string;
  icon: ReactNode;
  invertTrend?: boolean;
  loading?: boolean;
  error?: boolean;
}) {
  if (loading) return <MetricSkeleton />;

  const up = (change ?? 0) >= 0;
  const good = invertTrend ? !up : up;

  return (
    <div className="min-w-0 border-t border-border pt-4">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
          {label}
        </p>
        <span className="shrink-0 text-subtle-foreground [&_svg]:size-4" aria-hidden="true">
          {icon}
        </span>
      </div>
      <p className="tabular mt-2 truncate text-[1.75rem] font-semibold leading-9 tracking-[-0.02em] text-foreground">
        {error ? "Unavailable" : value}
      </p>
      <div className="mt-1.5 flex min-w-0 items-center gap-1.5 text-xs">
        {!error && typeof change === "number" ? (
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-0.5 font-medium",
              good ? "text-success" : "text-destructive",
            )}
          >
            {up ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
            {formatPercent(change)}
          </span>
        ) : null}
        {error ? (
          <span role="status" className="text-destructive">
            Couldn't load this metric
          </span>
        ) : (
          <span className="truncate text-muted-foreground">{hint}</span>
        )}
      </div>
    </div>
  );
}

export function MetricSkeleton() {
  return (
    <div className="border-t border-border pt-4" aria-busy="true">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-3 h-8 w-36" />
      <Skeleton className="mt-2.5 h-3 w-28" />
    </div>
  );
}
