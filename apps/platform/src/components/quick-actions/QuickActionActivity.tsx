import {
  Clock,
  CheckCircle2,
  ArrowUpRight,
  GraduationCap,
  Users,
  Coins,
  ShoppingCart,
} from "lucide-react";
import type { QuickActionActivityLog } from "@/data/quickActions";
import { Badge } from "@/components/ui/badge";

interface QuickActionActivityProps {
  activityLogs: QuickActionActivityLog[];
}

export function QuickActionActivity({ activityLogs }: QuickActionActivityProps) {
  const getIcon = (type: string) => {
    switch (type) {
      case "student":
        return <GraduationCap className="size-4 text-blue-600 dark:text-blue-400" />;
      case "affiliate":
        return <Users className="size-4 text-purple-600 dark:text-purple-400" />;
      case "commission":
        return <Coins className="size-4 text-amber-600 dark:text-amber-400" />;
      case "payout":
        return <ArrowUpRight className="size-4 text-violet-600 dark:text-violet-400" />;
      case "order":
        return <ShoppingCart className="size-4 text-emerald-600 dark:text-emerald-400" />;
      default:
        return <CheckCircle2 className="size-4 text-primary" />;
    }
  };

  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-card">
      <div className="flex items-center justify-between pb-3 border-b border-border/60">
        <div className="flex items-center gap-2">
          <Clock className="size-4 text-primary" />
          <h2 className="text-sm font-semibold tracking-wide text-foreground">
            Recent Quick Action Activity
          </h2>
        </div>
        <span className="text-xs text-muted-foreground">This session only</span>
      </div>

      <div className="mt-3 divide-y divide-border/60">
        {activityLogs.map((log) => (
          <div key={log.id} className="py-3 flex items-center justify-between gap-3 text-sm">
            <div className="flex items-center gap-3 min-w-0">
              <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted/60">
                {getIcon(log.type)}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium text-foreground">{log.actionTitle}</span>
                  <span className="font-semibold text-primary">{log.targetName}</span>
                </div>
                <p className="text-xs text-muted-foreground">{log.timestamp}</p>
              </div>
            </div>

            <Badge
              variant="outline"
              className="border-emerald-200 bg-emerald-50 text-emerald-700 text-[11px] shrink-0 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-400"
            >
              Completed
            </Badge>
          </div>
        ))}
      </div>
    </div>
  );
}
