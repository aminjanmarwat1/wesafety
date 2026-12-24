import { Star } from "lucide-react";
import type { QuickActionItem } from "@/data/quickActions";
import { QuickActionCard } from "./QuickActionCard";

interface FavoriteActionsProps {
  favorites: QuickActionItem[];
  onSelect: (action: QuickActionItem) => void;
  onToggleFavorite: (id: string, e: React.MouseEvent) => void;
}

export function FavoriteActions({
  favorites,
  onSelect,
  onToggleFavorite,
}: FavoriteActionsProps) {
  if (favorites.length === 0) return null;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Star className="size-4 text-amber-500 fill-amber-500" />
        <h2 className="text-sm font-semibold tracking-wide text-foreground">
          Favorite Actions
        </h2>
        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
          {favorites.length}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {favorites.map((action) => (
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
