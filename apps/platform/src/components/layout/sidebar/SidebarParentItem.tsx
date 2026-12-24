import { Link } from "@tanstack/react-router";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { isItemActive, type NavItem } from "@/config/navigation";
import { SidebarBadge } from "./SidebarBadge";
import { SidebarSubmenu } from "./SidebarSubmenu";
import { SidebarCollapsedPopover } from "./SidebarCollapsedPopover";

interface SidebarParentItemProps {
  item: NavItem;
  currentPath: string;
  isOpen?: boolean;
  collapsed: boolean;
  onToggle?: () => void;
  onNavigate?: (() => void) | undefined;
}

export function SidebarParentItem({
  item,
  currentPath,
  isOpen = false,
  collapsed,
  onToggle = () => {},
  onNavigate,
}: SidebarParentItemProps) {
  const Icon = item.icon;
  const parentActive = isItemActive(item, currentPath);
  const hasChildren = Boolean(item.children && item.children.length > 0);

  // When sidebar is collapsed, render floating SaaS popover
  if (collapsed) {
    return (
      <SidebarCollapsedPopover item={item} currentPath={currentPath} onNavigate={onNavigate} />
    );
  }

  // Direct link if no children (e.g. Dashboard) — no submenu to expand
  if (!hasChildren && item.path) {
    return (
      <Link
        to={item.path as any}
        onClick={onNavigate}
        aria-current={parentActive ? "page" : undefined}
        className={cn(
          "group relative flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-[7px] text-[13.5px] font-medium transition-colors duration-150 outline-none select-none",
          "focus-visible:ring-2 focus-visible:ring-sidebar-ring",
          parentActive
            ? "bg-sidebar-active text-sidebar-active-foreground"
            : "text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground",
        )}
      >
        <span className="relative flex items-center gap-3 min-w-0">
          <Icon
            className={cn(
              "size-[17px] shrink-0 transition-colors",
              parentActive
                ? "text-sidebar-primary"
                : "text-sidebar-muted/80 group-hover:text-sidebar-foreground",
            )}
          />
          <span className="truncate">{item.title}</span>
        </span>
        {item.badge && (
          <span className="ml-auto shrink-0">
            <SidebarBadge value={item.badge} active={parentActive} />
          </span>
        )}
      </Link>
    );
  }

  const submenuId = `submenu-${item.title.toLowerCase().replace(/\s+/g, "-")}`;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        aria-controls={submenuId}
        className={cn(
          "group relative flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-lg px-2.5 py-[7px] text-[13.5px] font-medium transition-colors duration-150 outline-none select-none",
          "focus-visible:ring-2 focus-visible:ring-sidebar-ring",
          parentActive
            ? "bg-sidebar-active text-sidebar-active-foreground"
            : "text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground",
        )}
      >
        {/* Left: Indicator + Icon + Title */}
        <span className="relative flex items-center gap-3 min-w-0">
          <Icon
            className={cn(
              "size-[17px] shrink-0 transition-colors",
              parentActive
                ? "text-sidebar-primary"
                : "text-sidebar-muted/80 group-hover:text-sidebar-foreground",
            )}
          />
          <span className="truncate">{item.title}</span>
        </span>

        {/* Right: Badge before Chevron, Chevron aligned to the far right */}
        <span className="ml-auto flex shrink-0 items-center gap-2">
          {item.badge && <SidebarBadge value={item.badge} active={parentActive} />}
          {isOpen ? (
            <ChevronDown className="size-4 text-sidebar-muted transition-colors group-hover:text-sidebar-foreground" />
          ) : (
            <ChevronRight className="size-4 text-sidebar-muted/70 transition-colors group-hover:text-sidebar-foreground" />
          )}
        </span>
      </button>

      {/* Submenu */}
      <SidebarSubmenu
        item={item}
        currentPath={currentPath}
        isOpen={isOpen}
        onNavigate={onNavigate}
      />
    </div>
  );
}

// Backwards compatibility alias for SidebarItem
export { SidebarParentItem as SidebarItem };
