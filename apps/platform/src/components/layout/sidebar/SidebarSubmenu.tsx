import { cn } from "@/lib/utils";
import type { NavItem, NavSubItem } from "@/config/navigation";
import { SidebarSubmenuItem } from "./SidebarSubmenuItem";

interface SidebarSubmenuProps {
  item: NavItem;
  currentPath: string;
  isOpen: boolean;
  onNavigate?: (() => void) | undefined;
}

export function SidebarSubmenu({ item, currentPath, isOpen, onNavigate }: SidebarSubmenuProps) {
  if (!item.children || item.children.length === 0) return null;

  return (
    <div
      id={`submenu-${item.title.toLowerCase().replace(/\s+/g, "-")}`}
      role="region"
      aria-label={`${item.title} submenu`}
      style={{
        display: "grid",
        gridTemplateRows: isOpen ? "1fr" : "0fr",
        transition: "grid-template-rows 200ms cubic-bezier(0.4, 0, 0.2, 1), opacity 200ms ease",
        opacity: isOpen ? 1 : 0,
      }}
      className={cn("overflow-hidden", !isOpen && "pointer-events-none invisible")}
    >
      <div className="min-h-0 overflow-hidden">
        <ul
          className="relative ml-5 mt-1 space-y-0.5 border-l border-sidebar-border/50 py-1 pl-3.5"
          role="menu"
        >
          {item.children.map((child: NavSubItem) => (
            <SidebarSubmenuItem
              key={child.title}
              child={child}
              parentItem={item}
              currentPath={currentPath}
              onNavigate={onNavigate}
            />
          ))}
        </ul>
      </div>
    </div>
  );
}
