import { Clock, Table as TableIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type ActivityViewMode = "timeline" | "table";

interface ActivityViewSwitcherProps {
  view: ActivityViewMode;
  onViewChange: (view: ActivityViewMode) => void;
}

export function ActivityViewSwitcher({ view, onViewChange }: ActivityViewSwitcherProps) {
  return (
    <div className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => onViewChange("timeline")}
        className={cn(
          "h-8 gap-1.5 px-3 text-xs font-medium rounded-md transition-all",
          view === "timeline"
            ? "bg-background text-foreground shadow-sm hover:bg-background"
            : "text-muted-foreground hover:text-foreground hover:bg-transparent"
        )}
      >
        <Clock className="size-3.5" />
        <span>Timeline</span>
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => onViewChange("table")}
        className={cn(
          "h-8 gap-1.5 px-3 text-xs font-medium rounded-md transition-all",
          view === "table"
            ? "bg-background text-foreground shadow-sm hover:bg-background"
            : "text-muted-foreground hover:text-foreground hover:bg-transparent"
        )}
      >
        <TableIcon className="size-3.5" />
        <span>Table</span>
      </Button>
    </div>
  );
}
