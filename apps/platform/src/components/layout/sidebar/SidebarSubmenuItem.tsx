import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import type { NavItem, NavSubItem } from "@/config/navigation";
import { isChildActive } from "@/config/navigation";
import { SidebarBadge } from "./SidebarBadge";

interface SidebarSubmenuItemProps {
  child: NavSubItem;
  parentItem: NavItem;
  currentPath: string;
  onNavigate?: (() => void) | undefined;
}

export function SidebarSubmenuItem({
  child,
  parentItem,
  currentPath,
  onNavigate,
}: SidebarSubmenuItemProps) {
  const active = isChildActive(child, parentItem, currentPath);

  return (
    <li role="none">
      <Link
        to={child.path as any}
        role="menuitem"
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={cn(
          "group relative flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-[13px] transition-all duration-150 outline-none select-none",
          "focus-visible:ring-1 focus-visible:ring-sidebar-ring",
          active
            ? "bg-sidebar-active font-medium text-sidebar-active-foreground"
            : "font-normal text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground",
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          {/* Dot indicator: blue when active, muted on hover */}
          <span
            className={cn(
              "size-1.5 shrink-0 rounded-full transition-all duration-150",
              active ? "bg-sidebar-primary" : "bg-sidebar-muted/40 group-hover:bg-sidebar-muted/70",
            )}
            aria-hidden="true"
          />
          <span className="truncate">{child.title}</span>
        </div>

        {child.badge ? (
          <SidebarBadge value={child.badge} active={active} className="text-[10px] px-1 py-0" />
        ) : null}
      </Link>
    </li>
  );
}
