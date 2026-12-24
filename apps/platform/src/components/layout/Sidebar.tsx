import { useEffect, useMemo, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { cn } from "@/lib/utils";
import { getNavSections, isItemActive, type NavSection } from "@/config/navigation";
import { currentUser } from "@/lib/roles";
import { SidebarSection } from "./sidebar/SidebarSection";
import { SidebarProfile } from "./sidebar/SidebarProfile";

export function BrandMark({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <div className="relative grid size-8 shrink-0 place-items-center overflow-hidden rounded-lg bg-[#013565]">
        <img src="/logo.png" alt="TST Education" className="size-full object-contain" />
      </div>
      {!collapsed ? (
        <span className="min-w-0">
          <span className="block truncate text-[13.5px] font-semibold tracking-[-0.01em] text-sidebar-foreground">
            TST Partner
          </span>
          <span className="block truncate text-[11px] text-sidebar-muted">Education Platform</span>
        </span>
      ) : null}
    </div>
  );
}

export function SidebarNav({
  collapsed = false,
  onToggleCollapse,
  onNavigate,
}: {
  collapsed?: boolean;
  onToggleCollapse?: (() => void) | undefined;
  onNavigate?: (() => void) | undefined;
}) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  // Stable memoized navigation sections
  const sections = useMemo(() => getNavSections(currentUser.role), []);

  // Track expanded/collapsed SECTIONS (e.g. "MANAGEMENT", "FINANCIAL").
  // Collapsed by default — only the section labels show until clicked — except
  // whichever section holds the page we're currently on, so it isn't hidden on load.
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const section of sections) {
      initial[section.label] = section.items.some((item) => isItemActive(item, pathname));
    }
    return initial;
  });

  // Track route changes so auto-expansion only triggers when user actually navigates to a new page
  const prevPathRef = useRef<string>(pathname);

  useEffect(() => {
    if (prevPathRef.current === pathname) return;
    prevPathRef.current = pathname;

    // Reveal whichever section contains the newly active page, in case it was collapsed.
    for (const section of sections) {
      if (section.items.some((item) => isItemActive(item, pathname))) {
        setOpenSections((prev) => {
          if (prev[section.label]) return prev;
          return { ...prev, [section.label]: true };
        });
        return;
      }
    }
  }, [pathname, sections]);

  // Section header toggle handler: clicking a section header (e.g. "MANAGEMENT")
  // shows/hides all the pages listed under it.
  const handleToggleSection = (section: NavSection) => {
    setOpenSections((prev) => ({
      ...prev,
      [section.label]: !prev[section.label],
    }));
  };

  return (
    <aside
      className="flex h-full flex-col bg-sidebar text-sidebar-foreground select-none"
      aria-label="Sidebar Navigation"
    >
      {/* Fixed Header / Brand Mark */}
      <div
        className={cn(
          "flex h-16 shrink-0 items-center gap-2 border-b border-sidebar-border px-4",
          collapsed && "justify-center px-2",
        )}
      >
        <BrandMark collapsed={collapsed} />

        {onToggleCollapse && !collapsed ? (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Collapse sidebar"
            className="ml-auto hidden cursor-pointer rounded-lg p-1.5 text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring lg:block"
          >
            <PanelLeftClose className="size-4" />
          </button>
        ) : null}
      </div>

      {/* Expand button when collapsed */}
      {onToggleCollapse && collapsed ? (
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label="Expand sidebar"
          className="mx-auto mt-3 hidden cursor-pointer rounded-lg p-1.5 text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring lg:block"
        >
          <PanelLeftOpen className="size-4" />
        </button>
      ) : null}

      {/* Independent vertically scrollable navigation */}
      <nav
        className={cn("flex-1 overflow-y-auto scrollbar-slim py-3", collapsed ? "px-1.5" : "px-3")}
        aria-label="Main Navigation Menu"
      >
        {sections.map((section: NavSection) => (
          <SidebarSection
            key={section.label}
            section={section}
            currentPath={pathname}
            collapsed={collapsed}
            isOpen={openSections[section.label] ?? false}
            onToggleSection={handleToggleSection}
            onNavigate={onNavigate}
          />
        ))}
      </nav>

      {/* Fixed Bottom: Help & Support + Profile Area */}
      <SidebarProfile collapsed={collapsed} currentPath={pathname} onNavigate={onNavigate} />
    </aside>
  );
}

// Re-export modular components for clean architecture and reusability
export { SidebarNav as Sidebar };
export { SidebarBadge } from "./sidebar/SidebarBadge";
export { SidebarSubmenu } from "./sidebar/SidebarSubmenu";
export { SidebarSubmenuItem } from "./sidebar/SidebarSubmenuItem";
export { SidebarParentItem } from "./sidebar/SidebarParentItem";
export { SidebarParentItem as SidebarItem } from "./sidebar/SidebarParentItem";
export { SidebarSection } from "./sidebar/SidebarSection";
export { SidebarProfile } from "./sidebar/SidebarProfile";
export { SidebarCollapsedPopover } from "./sidebar/SidebarCollapsedPopover";
export { SidebarCollapsedSectionPopover } from "./sidebar/SidebarCollapsedSectionPopover";
