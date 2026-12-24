import { cn } from "@/lib/utils";
import { labelize } from "@/lib/format";

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

const toneClasses: Record<Tone, string> = {
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning-foreground",
  danger: "bg-destructive-soft text-destructive",
  info: "bg-info-soft text-info",
  neutral: "bg-muted text-muted-foreground",
};

const statusTones: Record<string, Tone> = {
  active: "success",
  paid: "success",
  completed: "success",
  approved: "success",
  converted: "success",
  published: "success",
  fulfilled: "success",
  pending: "warning",
  processing: "warning",
  requested: "warning",
  invited: "warning",
  scheduled: "warning",
  signed_up: "warning",
  on_leave: "warning",
  paused: "warning",
  in_progress: "info",
  clicked: "info",
  draft: "neutral",
  inactive: "neutral",
  archived: "neutral",
  expired: "neutral",
  cancelled: "neutral",
  disabled: "neutral",
  out_of_stock: "danger",
  failed: "danger",
  rejected: "danger",
  refunded: "danger",
  suspended: "danger",
  dropped: "danger",
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const tone = statusTones[status] ?? "neutral";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium",
        toneClasses[tone],
        className,
      )}
    >
      <span className="size-1.5 rounded-full bg-current opacity-70" />
      {labelize(status)}
    </span>
  );
}
