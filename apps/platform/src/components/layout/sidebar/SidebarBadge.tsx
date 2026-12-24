import { cn } from "@/lib/utils";

interface SidebarBadgeProps {
  value: string | number;
  className?: string;
  active?: boolean;
}

export function SidebarBadge({ value, className, active = false }: SidebarBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center justify-center rounded-full px-1.5 py-px text-[10.5px] font-semibold tabular tracking-tight transition-colors",
        active
          ? "bg-sidebar-primary text-sidebar-primary-foreground"
          : "bg-sidebar-active text-sidebar-active-foreground",
        className,
      )}
      aria-label={`${value} items`}
    >
      {value}
    </span>
  );
}
