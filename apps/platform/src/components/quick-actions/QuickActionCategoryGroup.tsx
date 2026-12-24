import type { QuickActionCategory, QuickActionItem } from "@/data/quickActions";
import { QuickActionCard } from "./QuickActionCard";

interface QuickActionCategoryGroupProps {
  category: QuickActionCategory;
  actions: QuickActionItem[];
  onSelect: (action: QuickActionItem) => void;
  onToggleFavorite: (id: string, e: React.MouseEvent) => void;
}

export function QuickActionCategoryGroup({
  category,
  actions,
  onSelect,
  onToggleFavorite,
}: QuickActionCategoryGroupProps) {
  if (actions.length === 0) return null;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {category}
        </h2>
        <div className="h-px flex-1 bg-border/60" />
        <span className="text-[11px] font-medium text-muted-foreground">
          {actions.length} {actions.length === 1 ? "action" : "actions"}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {actions.map((action) => (
          <QuickActionCard
            key={action.id}
            action={action}
            onSelect={onSelect}
            onToggleFavorite={onToggleFavorite}
          />
        ))}
      </div>
    </div>
  );
}
