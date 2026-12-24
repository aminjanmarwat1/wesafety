import { useState, type ReactNode } from "react";
import { Check, Copy, TrendingDown, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { copyText } from "./affiliateMeta";

export { StudentAvatar as AffiliateAvatar } from "../students/StudentBits";

/** "12% custom" or "Course rates (10–12%)". */
export function RateText({
  rate,
  range,
  className,
}: {
  rate: number | null;
  range?: [number, number] | undefined;
  className?: string;
}) {
  return rate === null ? (
    <span className={cn("text-muted-foreground", className)}>
      Course rates
      {range ? ` (${range[0] === range[1] ? range[0] : `${range[0]}–${range[1]}`}%)` : ""}
    </span>
  ) : (
    <span className={className}>
      {rate}% <span className="text-xs text-muted-foreground">custom</span>
    </span>
  );
}

export function TrendChip({ value, label }: { value: number | null; label?: string }) {
  if (value === null)
    return <span className="text-xs text-muted-foreground">{label ?? "New"}</span>;
  const up = value >= 0;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium",
        up ? "bg-success-soft text-success" : "bg-destructive-soft text-destructive",
      )}
    >
      {up ? <TrendingUp className="size-3.5" /> : <TrendingDown className="size-3.5" />}
      {`${up ? "+" : ""}${value.toFixed(1)}%`}
    </span>
  );
}

export function CopyButton({
  value,
  label = "Copy",
  toastText = "Copied to clipboard.",
  size = "sm",
  variant = "outline",
  iconOnly = false,
  className,
}: {
  value: string;
  label?: string;
  toastText?: string;
  size?: "sm" | "default" | "icon";
  variant?: "outline" | "ghost";
  iconOnly?: boolean;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      size={iconOnly ? "icon" : size}
      variant={variant}
      className={cn(iconOnly && "size-8", className)}
      aria-label={iconOnly ? label : undefined}
      onClick={() =>
        copyText(value).then(
          () => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
            toast.success(toastText);
          },
          () => toast.error("Couldn't copy — your browser blocked clipboard access."),
        )
      }
    >
      {copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
      {iconOnly ? null : label}
    </Button>
  );
}

export function MiniStat({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: string;
  hint?: ReactNode;
  icon: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-xl border border-border bg-card p-4 shadow-card">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="tabular block truncate text-lg font-semibold text-foreground">
          {value}
        </span>
        <span className="block truncate text-xs text-muted-foreground">{label}</span>
        {hint ? <span className="mt-1 block">{hint}</span> : null}
      </span>
    </div>
  );
}

const TONES = {
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning-foreground",
  danger: "bg-destructive-soft text-destructive",
  info: "bg-info-soft text-info",
  neutral: "bg-muted text-muted-foreground",
} as const;

/** Same look as StatusBadge, with an explicit tone (for affiliate-only statuses). */
export function ToneBadge({ tone, label }: { tone: keyof typeof TONES; label: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium",
        TONES[tone],
      )}
    >
      <span className="size-1.5 rounded-full bg-current opacity-70" />
      {label}
    </span>
  );
}

/** Horizontal bar used for funnels and shares. */
export function ShareBar({
  value,
  label,
  className,
}: {
  value: number;
  label: string;
  className?: string;
}) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
    >
      <div
        className={cn("h-full rounded-full bg-primary transition-[width] duration-500", className)}
        style={{ width: `${Math.max(value > 0 ? 2 : 0, Math.min(100, value))}%` }}
      />
    </div>
  );
}
