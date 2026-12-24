import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { isChildActive, isItemActive, type NavItem, type NavSubItem } from "@/config/navigation";
import { SidebarBadge } from "./SidebarBadge";

interface SidebarCollapsedPopoverProps {
  item: NavItem;
  currentPath: string;
  onNavigate?: (() => void) | undefined;
}

export function SidebarCollapsedPopover({
  item,
  currentPath,
  onNavigate,
}: SidebarCollapsedPopoverProps) {
  const [open, setOpen] = useState(false);
  const Icon = item.icon;
  const parentActive = isItemActive(item, currentPath);
  const hasChildren = Boolean(item.children && item.children.length > 0);

  // Direct link if no children (e.g. Dashboard)
  if (!hasChildren && item.path) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Link
            to={item.path as any}
            onClick={onNavigate}
            aria-label={item.title}
            aria-current={parentActive ? "page" : undefined}
            className={cn(
              "relative mx-auto flex size-9 items-center justify-center rounded-lg transition-colors duration-150 outline-none",
              "focus-visible:ring-2 focus-visible:ring-sidebar-ring",
              parentActive
                ? "bg-sidebar-active text-sidebar-primary"
                : "text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground",
            )}
          >
            <Icon className="size-[18px] shrink-0" />
            {item.badge && (
              <span className="absolute -top-1 -right-1 flex min-w-4 items-center justify-center rounded-full bg-sidebar-primary px-1 text-[10px] font-bold text-sidebar-primary-foreground shadow-sm">
                {item.badge}
              </span>
            )}
          </Link>
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={12}>
          {item.title}
        </TooltipContent>
      </Tooltip>
    );
  }

  // Expandable parent menu -> Floating Popover
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={item.title}
              aria-expanded={open}
              className={cn(
                "relative mx-auto flex size-9 items-center justify-center rounded-lg transition-colors duration-150 outline-none",
                "focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                parentActive
                  ? "bg-sidebar-active text-sidebar-primary"
                  : "text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground",
              )}
            >
              <Icon className="size-[18px] shrink-0" />
              {item.badge && (
                <span className="absolute -top-1 -right-1 flex min-w-4 items-center justify-center rounded-full bg-sidebar-primary px-1 text-[10px] font-bold text-sidebar-primary-foreground shadow-sm">
                  {item.badge}
                </span>
              )}
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        {!open ? (
          <TooltipContent side="right" sideOffset={12}>
            {item.title}
          </TooltipContent>
        ) : null}
      </Tooltip>

      <PopoverContent
        side="right"
        align="start"
        sideOffset={14}
        className="app-nav w-56 rounded-xl border border-sidebar-border bg-sidebar p-2 text-sidebar-foreground shadow-menu"
      >
        {/* Popover Header */}
        <div className="flex items-center justify-between border-b border-sidebar-border/60 px-2.5 pb-2 pt-1">
          <div className="flex items-center gap-2">
            <Icon className="size-4 text-sidebar-primary" />
            <span className="text-xs font-semibold text-sidebar-foreground">{item.title}</span>
          </div>
          {item.badge && (
            <SidebarBadge value={item.badge} active={parentActive} className="text-[10px]" />
          )}
        </div>

        {/* Floating Submenu Items */}
        <ul className="mt-1.5 space-y-0.5" role="menu">
          {item.children?.map((child: NavSubItem) => {
            const active = isChildActive(child, item, currentPath);

            return (
              <li key={child.title} role="none">
                <Link
                  to={child.path as any}
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onNavigate?.();
                  }}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors outline-none",
                    "focus-visible:ring-1 focus-visible:ring-sidebar-ring",
                    active
                      ? "bg-sidebar-active font-medium text-sidebar-active-foreground"
                      : "text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground",
                  )}
                >
                  <div className="flex items-center gap-2 truncate">
                    <span
                      className={cn(
                        "size-1.5 shrink-0 rounded-full",
                        active ? "bg-sidebar-primary" : "bg-sidebar-muted/40",
                      )}
                    />
                    <span className="truncate">{child.title}</span>
                  </div>
                  {child.badge && (
                    <SidebarBadge value={child.badge} active={active} className="text-[10px]" />
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
