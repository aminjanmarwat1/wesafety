import {
  CalendarPlus,
  CheckCircle2,
  CircleDot,
  Pencil,
  PhoneCall,
  UserPlus,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { LeadActivity, LeadActivityKind } from "@/api/sales";

const ACTIVITY_ICON: Record<LeadActivityKind, typeof PhoneCall> = {
  created: UserPlus,
  contact: PhoneCall,
  status: CircleDot,
  follow_up: CalendarPlus,
  edited: Pencil,
  converted: CheckCircle2,
  lost: XCircle,
};
const ACTIVITY_TONE: Partial<Record<LeadActivityKind, string>> = {
  converted: "bg-success-soft text-success",
  lost: "bg-destructive/10 text-destructive",
};

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Newest-first list of everything that happened with a lead or customer. */
export function ActivityTimeline({ items }: { items: LeadActivity[] }) {
  return (
    <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[13px] before:top-2 before:w-px before:bg-border">
      {items.map((a) => {
        const Icon = ACTIVITY_ICON[a.kind];
        return (
          <li key={a.id} className="relative flex gap-3">
            <span
              className={cn(
                "relative grid size-7 shrink-0 place-items-center rounded-full border-2 border-card",
                ACTIVITY_TONE[a.kind] ?? "bg-primary-soft text-primary",
              )}
            >
              <Icon className="size-3.5" />
            </span>
            <div className="min-w-0 pt-0.5">
              <p className="text-sm font-medium">{a.title}</p>
              {a.detail ? <p className="text-xs text-muted-foreground">{a.detail}</p> : null}
              <p className="mt-0.5 text-[11px] text-subtle-foreground">{dateTime(a.at)}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
