import { ArrowRight, Star } from "lucide-react";
import { cn } from "@/lib/utils";
import type { QuickActionItem } from "@/data/quickActions";
import { getQuickActionIcon } from "./quickActionIcons";

interface QuickActionCardProps {
  action: QuickActionItem;
  onSelect: (action: QuickActionItem) => void;
  onToggleFavorite: (id: string, e: React.MouseEvent) => void;
}

export function QuickActionCard({
  action,
  onSelect,
  onToggleFavorite,
}: QuickActionCardProps) {
  return (
    <div
      onClick={() => onSelect(action)}
      className="group relative flex flex-col justify-between rounded-xl border border-border bg-card p-5 shadow-card hover:shadow-elevated hover:border-primary/40 transition-all duration-200 cursor-pointer"
    >
      {/* Top row: Icon container and actions (favorite star + arrow) */}
      <div className="flex items-start justify-between gap-3">
        <div className="grid size-10 place-items-center rounded-xl bg-primary-soft text-primary group-hover:bg-primary group-hover:text-primary-foreground transition-colors duration-200 shrink-0">
          {getQuickActionIcon(action.iconName, "size-5")}
        </div>

        <div className="flex items-center gap-1.5">
          {/* Favorite Toggle Star */}
          <button
            type="button"
            onClick={(e) => onToggleFavorite(action.id, e)}
            className={cn(
              "grid size-8 place-items-center rounded-lg text-muted-foreground transition-all duration-150 hover:bg-muted/70 hover:text-amber-500",
              action.favorite && "text-amber-500 fill-amber-500 hover:text-amber-600"
            )}
            title={action.favorite ? "Remove from favorites" : "Mark as favorite"}
            aria-label={action.favorite ? "Remove from favorites" : "Mark as favorite"}
          >
            <Star
              className={cn(
                "size-4 transition-transform group-hover:scale-105",
                action.favorite && "fill-amber-500 text-amber-500"
              )}
            />
          </button>

          {/* Action indicator arrow */}
          <div className="grid size-8 place-items-center rounded-lg text-muted-foreground group-hover:text-primary transition-colors">
            <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-1" />
          </div>
        </div>
      </div>

      {/* Middle: Title & Description */}
      <div className="mt-4 flex-1">
        <h3 className="text-base font-semibold text-foreground group-hover:text-primary transition-colors line-clamp-1">
          {action.title}
        </h3>
        <p className="mt-1 text-xs text-muted-foreground line-clamp-2 leading-relaxed">
          {action.description}
        </p>
      </div>

      {/* Bottom: Category tag */}
      <div className="mt-4 pt-3 border-t border-border/50 flex items-center justify-between text-xs text-muted-foreground">
        <span className="font-medium text-[11px] uppercase tracking-wider text-muted-foreground/80">
          {action.category}
        </span>
        {action.lastUsed && (
          <span className="text-[11px] text-muted-foreground/70 truncate">
            {action.lastUsed}
          </span>
        )}
      </div>
    </div>
  );
}
