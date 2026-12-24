import * as React from "react";
import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Minimal metric block — see AdminKpiCard for the same look with percent trends. */
export function StatCard({
  label,
  value,
  change,
  changeLabel,
  tone,
  icon,
  loading = false,
  error = false,
}: {
  label: string;
  value: string;
  /** A number shows as a trend; text shows as a short note. */
  change?: number | string | undefined;
  changeLabel?: string | undefined;
  tone?: "positive" | "negative" | "warning" | "neutral" | undefined;
  icon?: ReactNode | undefined;
  loading?: boolean | undefined;
  error?: boolean | undefined;
}) {
  if (loading)
    return (
      <div className="border-t border-border pt-4" aria-busy="true">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="mt-3 h-8 w-36" />
        <Skeleton className="mt-2.5 h-3 w-28" />
      </div>
    );

  const positive = typeof change === "number" ? change >= 0 : tone !== "negative";

  return (
    <div className="min-w-0 border-t border-border pt-4">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
          {label}
        </p>
        {icon ? (
          <span className="shrink-0 text-subtle-foreground [&_svg]:size-4" aria-hidden="true">
            {typeof icon === "function" ||
            (typeof icon === "object" && icon !== null && "render" in (icon as object))
              ? React.createElement(icon as React.ElementType, { className: "size-4" })
              : icon}
          </span>
        ) : null}
      </div>
      <p className="tabular mt-2 truncate text-[1.75rem] font-semibold leading-9 tracking-[-0.02em] text-foreground">
        {error ? "Unavailable" : value}
      </p>
      <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
        {!error && typeof change === "number" ? (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 font-medium",
              positive ? "text-success" : "text-destructive",
            )}
          >
            {positive ? (
              <ArrowUpRight className="size-3.5" />
            ) : (
              <ArrowDownRight className="size-3.5" />
            )}
            {positive ? "+" : ""}
            {change}
          </span>
        ) : null}
        {!error && typeof change === "string" ? (
          <span
            className={cn(
              tone === "positive"
                ? "text-success"
                : tone === "negative"
                  ? "text-destructive"
                  : tone === "warning"
                    ? "text-warning-foreground"
                    : "text-muted-foreground",
            )}
          >
            {change}
          </span>
        ) : null}
        {error ? (
          <span role="status" className="text-destructive">
            Couldn't load this metric
          </span>
        ) : changeLabel ? (
          <span className="text-muted-foreground">{changeLabel}</span>
        ) : null}
      </div>
    </div>
  );
}

export function DataCard({
  title,
  description,
  actions,
  children,
  className,
  padded = true,
}: {
  title: string;
  description?: string | undefined;
  actions?: ReactNode | undefined;
  children: ReactNode;
  className?: string | undefined;
  padded?: boolean | undefined;
}) {
  return (
    <section className={cn("min-w-0 rounded-xl border border-border bg-card", className)}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 px-6 pb-1 pt-5">
        <div className="min-w-0">
          <h2 className="truncate text-[15px] font-semibold text-foreground">{title}</h2>
          {description ? (
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {actions}
      </div>
      <div className={cn(padded ? "px-6 pb-6 pt-4" : "pb-2 pt-2")}>{children}</div>
    </section>
  );
}
