import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { isItemActive, type NavItem, type NavSection } from "@/config/navigation";
import { SidebarBadge } from "./SidebarBadge";

interface SidebarCollapsedSectionPopoverProps {
  section: NavSection;
  currentPath: string;
  onNavigate?: (() => void) | undefined;
}

/**
 * Collapsed (icon-only) sidebar: a whole section (e.g. "MANAGEMENT") collapses
 * into ONE icon — its currently-active page's icon, or its first page's icon
 * otherwise. Clicking it opens a floating popover listing that section's pages,
 * mirroring SidebarCollapsedPopover's per-item flyout but one level up.
 */
export function SidebarCollapsedSectionPopover({
  section,
  currentPath,
  onNavigate,
}: SidebarCollapsedSectionPopoverProps) {
  const [open, setOpen] = useState(false);
  const activeItem = section.items.find((item) => isItemActive(item, currentPath));
  const representativeItem = activeItem ?? section.items[0];
  if (!representativeItem) return null;
  const Icon = representativeItem.icon;
  const sectionActive = Boolean(activeItem);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={section.label}
              aria-expanded={open}
              className={cn(
                "relative mx-auto flex size-9 items-center justify-center rounded-lg transition-colors duration-150 outline-none",
                "focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                sectionActive
                  ? "bg-sidebar-active text-sidebar-primary"
                  : "text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground",
              )}
            >
              <Icon className="size-[18px] shrink-0" />
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        {!open ? (
          <TooltipContent side="right" sideOffset={12}>
            {section.label}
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
        <div className="border-b border-sidebar-border/60 px-2.5 pb-2 pt-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground">
            {section.label}
          </span>
        </div>

        {/* Floating list of this section's pages */}
        <ul className="mt-1.5 space-y-0.5" role="menu">
          {section.items.map((item: NavItem) => {
            const active = isItemActive(item, currentPath);
            const ItemIcon = item.icon;

            return (
              <li key={item.title} role="none">
                <Link
                  to={item.path as any}
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onNavigate?.();
                  }}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors outline-none",
                    "focus-visible:ring-1 focus-visible:ring-sidebar-ring",
                    active
                      ? "bg-sidebar-active font-medium text-sidebar-active-foreground"
                      : "text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground",
                  )}
                >
                  <ItemIcon
                    className={cn(
                      "size-3.5 shrink-0",
                      active ? "text-sidebar-primary" : "text-sidebar-muted",
                    )}
                  />
                  <span className="truncate flex-1">{item.title}</span>
                  {item.badge && (
                    <SidebarBadge value={item.badge} active={active} className="text-[10px]" />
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
