import { ArrowRight, Star } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AdminQuickAction } from "./adminQuickActions";

function FavoriteButton({
  action,
  favorite,
  onToggle,
}: {
  action: AdminQuickAction;
  favorite: boolean;
  onToggle: (id: string) => void;
}) {
  const label = favorite
    ? `Remove ${action.title} from favorites`
    : `Add ${action.title} to favorites`;
  return (
    <button
      type="button"
      onClick={() => onToggle(action.id)}
      aria-pressed={favorite}
      aria-label={label}
      title={favorite ? "Remove from favorites" : "Add to favorites"}
      className={cn(
        "relative z-10 grid size-8 place-items-center rounded-lg outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
        favorite ? "text-amber-500" : "text-muted-foreground hover:text-amber-500",
      )}
    >
      <Star className={cn("size-4", favorite && "fill-current")} />
    </button>
  );
}

/**
 * Same look as the Super Admin quick-action card. The whole card is one button
 * (stretched over the card), with the favorite star as a separate button on top.
 */
export function QuickActionCard({
  action,
  favorite,
  meta,
  onOpen,
  onToggleFavorite,
}: {
  action: AdminQuickAction;
  favorite: boolean;
  meta?: string | undefined;
  onOpen: (action: AdminQuickAction) => void;
  onToggleFavorite: (id: string) => void;
}) {
  const Icon = action.icon;
  return (
    <article className="group relative flex flex-col rounded-xl border border-border bg-card p-5 shadow-card transition-all duration-200 hover:border-primary/40 hover:shadow-elevated has-[button.qa-open:focus-visible]:ring-2 has-[button.qa-open:focus-visible]:ring-ring">
      <div className="flex items-start justify-between gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary transition-colors duration-200 group-hover:bg-primary group-hover:text-primary-foreground">
          <Icon className="size-5" />
        </span>
        <FavoriteButton action={action} favorite={favorite} onToggle={onToggleFavorite} />
      </div>

      <h3 className="mt-4 text-base font-semibold text-foreground transition-colors group-hover:text-primary">
        <button
          type="button"
          onClick={() => onOpen(action)}
          className="qa-open text-left outline-none after:absolute after:inset-0 after:rounded-xl after:content-['']"
        >
          {action.title}
        </button>
      </h3>
      <p className="mt-1 flex-1 text-xs leading-relaxed text-muted-foreground">
        {action.description}
      </p>

      <div className="mt-4 flex items-center justify-between border-t border-border/50 pt-3 text-xs">
        <span className="truncate text-[11px] font-medium uppercase tracking-wider text-muted-foreground/80">
          {meta ?? action.category}
        </span>
        <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-all duration-200 group-hover:translate-x-1 group-hover:text-primary" />
      </div>
    </article>
  );
}

/** Compact row card used by "Recently Used". */
export function QuickActionChip({
  action,
  subtitle,
  onOpen,
}: {
  action: AdminQuickAction;
  subtitle: string;
  onOpen: (action: AdminQuickAction) => void;
}) {
  const Icon = action.icon;
  return (
    <button
      type="button"
      onClick={() => onOpen(action)}
      className="group flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-card p-3.5 text-left shadow-xs outline-none transition-all duration-150 hover:border-primary/40 hover:shadow-card focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex min-w-0 items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
          <Icon className="size-4" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-foreground group-hover:text-primary">
            {action.title}
          </span>
          <span className="block truncate text-[11px] text-muted-foreground">{subtitle}</span>
        </span>
      </span>
      <ArrowRight className="size-3.5 shrink-0 text-muted-foreground transition-all group-hover:translate-x-0.5 group-hover:text-primary" />
    </button>
  );
}
