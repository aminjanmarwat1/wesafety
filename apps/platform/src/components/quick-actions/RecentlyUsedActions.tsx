import { History, ArrowRight } from "lucide-react";
import type { QuickActionItem } from "@/data/quickActions";
import { getQuickActionIcon } from "./quickActionIcons";

interface RecentlyUsedActionsProps {
  actions: QuickActionItem[];
  onSelect: (action: QuickActionItem) => void;
}

export function RecentlyUsedActions({ actions, onSelect }: RecentlyUsedActionsProps) {
  // Take top 4 recently used that have lastUsed timestamp
  const recentItems = actions.filter((a) => a.lastUsed).slice(0, 4);

  if (recentItems.length === 0) return null;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <History className="size-4 text-primary" />
        <h2 className="text-sm font-semibold tracking-wide text-foreground">
          Recently Used
        </h2>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {recentItems.map((item) => (
          <div
            key={item.id}
            onClick={() => onSelect(item)}
            className="group flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs hover:border-primary/40 hover:shadow-card transition-all duration-150 cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
                {getQuickActionIcon(item.iconName, "size-4")}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground group-hover:text-primary transition-colors truncate">
                  {item.title}
                </p>
                <p className="text-[11px] text-muted-foreground truncate">
                  Last used {item.lastUsed}
                </p>
              </div>
            </div>

            <ArrowRight className="size-3.5 text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0" />
          </div>
        ))}
      </div>
    </div>
  );
}
