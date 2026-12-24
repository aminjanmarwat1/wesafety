import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { NavItem, NavSection } from "@/config/navigation";
import { SidebarParentItem } from "./SidebarParentItem";
import { SidebarCollapsedSectionPopover } from "./SidebarCollapsedSectionPopover";

interface SidebarSectionProps {
  section: NavSection;
  currentPath: string;
  collapsed: boolean;
  isOpen: boolean;
  onToggleSection?: ((section: NavSection) => void) | undefined;
  onNavigate?: (() => void) | undefined;
}

export function SidebarSection({
  section,
  currentPath,
  collapsed,
  isOpen,
  onToggleSection,
  onNavigate,
}: SidebarSectionProps) {
  const listId = `section-${section.label.toLowerCase().replace(/\s+/g, "-")}`;

  // A section with a single item (e.g. "MAIN" → Dashboard) doesn't need a
  // group header at all — just show that one item directly, always.
  if (section.items.length === 1) {
    return (
      <div className="mb-4 last:mb-0">
        <ul className="space-y-0.5" role="list">
          <li>
            <SidebarParentItem
              item={section.items[0]!}
              currentPath={currentPath}
              collapsed={collapsed}
              onNavigate={onNavigate}
            />
          </li>
        </ul>
      </div>
    );
  }

  // Collapsed (icon-only) rail: the whole section collapses into ONE icon with a
  // flyout popover listing its pages — not every page's icon shown at once.
  if (collapsed) {
    return (
      <div className="mb-4 last:mb-0">
        <div className="mx-auto my-2.5 h-px w-6 bg-sidebar-border/70" />
        <SidebarCollapsedSectionPopover
          section={section}
          currentPath={currentPath}
          onNavigate={onNavigate}
        />
      </div>
    );
  }

  return (
    <div className="mb-4 last:mb-0">
      <button
        type="button"
        onClick={() => onToggleSection?.(section)}
        aria-expanded={isOpen}
        aria-controls={listId}
        title={`Toggle ${section.label} section`}
        className="group flex w-full cursor-pointer items-center justify-between px-3 pb-1.5 pt-2 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted/70 transition-colors hover:text-sidebar-foreground select-none outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring rounded-md text-left"
      >
        <span>{section.label}</span>
        {isOpen ? (
          <ChevronDown className="size-3.5 text-sidebar-muted/50 transition-colors group-hover:text-sidebar-muted" />
        ) : (
          <ChevronRight className="size-3.5 text-sidebar-muted/50 transition-colors group-hover:text-sidebar-muted" />
        )}
      </button>

      <div
        id={listId}
        role="region"
        aria-label={`${section.label} section`}
        style={{
          display: "grid",
          gridTemplateRows: isOpen ? "1fr" : "0fr",
          transition: "grid-template-rows 200ms cubic-bezier(0.4, 0, 0.2, 1), opacity 200ms ease",
          opacity: isOpen ? 1 : 0,
        }}
        className={cn("overflow-hidden", !isOpen && "pointer-events-none invisible")}
      >
        <div className="min-h-0 overflow-hidden">
          <ul className="space-y-0.5" role="list">
            {section.items.map((item: NavItem) => (
              <li key={item.title}>
                <SidebarParentItem
                  item={item}
                  currentPath={currentPath}
                  collapsed={collapsed}
                  onNavigate={onNavigate}
                />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
