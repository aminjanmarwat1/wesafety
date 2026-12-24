import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  User,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BrandMark } from "@/components/layout/Sidebar";
import { SidebarCollapsedSectionPopover } from "@/components/layout/sidebar/SidebarCollapsedSectionPopover";
import { SidebarParentItem } from "@/components/layout/sidebar/SidebarParentItem";
import { adminHelpItem, adminNavSections, visibleAdminNavSections } from "@/config/adminNavigation";
import { isItemActive, type NavSection } from "@/config/navigation";
import { useAdminProfile } from "@/hooks/useAdminProfile";
import { useCan } from "@/hooks/useCan";
import { toast } from "sonner";
import { getAdminSession, signOutAdmin } from "@/lib/adminAuth";
import { SIGN_OUT_UNCONFIRMED } from "@/lib/apiSession";
import { cn } from "@/lib/utils";
import { ProfileAvatar } from "../profile/ProfileAvatar";

/**
 * Admin sidebar — the same look and behaviour as the Super Admin sidebar
 * (collapsible section headings, icon rail when collapsed, Help & Support and the
 * account card pinned at the bottom), built from the shared sidebar pieces.
 */

/** One sidebar section: a collapsible heading over its modules (shared with the Affiliate portal). */
export function AdminSidebarSection({
  section,
  currentPath,
  collapsed,
  isOpen,
  onToggle,
  onNavigate,
}: {
  section: NavSection;
  currentPath: string;
  collapsed: boolean;
  isOpen: boolean;
  onToggle: () => void;
  onNavigate?: (() => void) | undefined;
}) {
  const listId = `admin-section-${section.label.toLowerCase().replace(/\s+/g, "-")}`;

  // "Main" (Dashboard) has no heading — the item is always shown.
  if (section.label === "Main") {
    return (
      <div className="mb-4 last:mb-0">
        <ul className="space-y-0.5" role="list">
          {section.items.map((item) => (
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
    );
  }

  // Icon rail: the section becomes one icon with a flyout of its modules.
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
        onClick={onToggle}
        aria-expanded={isOpen}
        aria-controls={listId}
        title={`Toggle ${section.label} section`}
        className="group flex w-full cursor-pointer select-none items-center justify-between rounded-md px-3 pb-1.5 pt-2 text-left text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted/70 outline-none transition-colors hover:text-sidebar-foreground focus-visible:ring-1 focus-visible:ring-sidebar-ring"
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
            {section.items.map((item) => (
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

const menuItemClass =
  "flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus:bg-sidebar-accent focus:text-sidebar-foreground";

function AdminSidebarFooter({
  collapsed,
  currentPath,
  onNavigate,
}: {
  collapsed: boolean;
  currentPath: string;
  onNavigate?: (() => void) | undefined;
}) {
  const navigate = useNavigate();
  const profile = useAdminProfile().data;
  const email = profile?.email ?? getAdminSession()?.email ?? "";
  const name = profile?.name ?? "Admin";

  async function signOut() {
    onNavigate?.();
    const ended = signOutAdmin();
    await navigate({ to: "/login" });
    // Stage 1.3.5: say so when the server couldn't confirm the sign-out.
    if (!(await ended)) toast.warning(SIGN_OUT_UNCONFIRMED);
  }

  return (
    <div className="shrink-0 border-t border-sidebar-border bg-sidebar p-3">
      <div className="mb-2">
        <SidebarParentItem
          item={adminHelpItem}
          currentPath={currentPath}
          collapsed={collapsed}
          onNavigate={onNavigate}
        />
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="User account menu"
            className={cn(
              "group flex w-full select-none items-center gap-3 rounded-lg border border-transparent p-1.5 text-left outline-none transition-colors hover:bg-sidebar-accent",
              "focus-visible:ring-2 focus-visible:ring-sidebar-ring",
              collapsed && "justify-center border-0 bg-transparent p-0 hover:bg-transparent",
            )}
          >
            <ProfileAvatar
              name={name}
              photo={profile?.photo}
              className="size-8 rounded-full bg-sidebar-active text-xs font-semibold text-sidebar-active-foreground"
            />
            {!collapsed ? (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-sidebar-foreground">
                    {name}
                  </span>
                  <span className="block truncate text-xs text-sidebar-muted">Admin</span>
                </span>
                <ChevronsUpDown className="size-4 shrink-0 text-sidebar-muted transition-colors group-hover:text-sidebar-foreground" />
              </>
            ) : null}
          </button>
        </DropdownMenuTrigger>

        <DropdownMenuContent
          side={collapsed ? "right" : "top"}
          align={collapsed ? "end" : "start"}
          sideOffset={12}
          className="app-nav w-60 rounded-xl border border-sidebar-border bg-sidebar p-1.5 text-sidebar-foreground shadow-menu"
        >
          <DropdownMenuLabel className="px-2 py-2">
            <div className="flex items-center gap-2.5">
              <ProfileAvatar
                name={name}
                photo={profile?.photo}
                className="size-8 rounded-lg bg-sidebar-primary text-xs font-bold text-sidebar-primary-foreground"
              />
              <div className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold text-sidebar-foreground">
                  {name}
                </span>
                <span className="block truncate text-[11px] font-normal text-sidebar-muted">
                  {email}
                </span>
              </div>
            </div>
            <div className="mt-2 inline-flex items-center rounded-full bg-sidebar-primary/20 px-2 py-0.5 text-[10px] font-medium text-sidebar-primary">
              Admin
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator className="bg-sidebar-border/80" />
          <DropdownMenuItem asChild>
            <Link to="/admin/profile" onClick={onNavigate} className={menuItemClass}>
              <User className="size-4" />
              <span>Profile</span>
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link to="/admin/settings" onClick={onNavigate} className={menuItemClass}>
              <Settings className="size-4" />
              <span>Settings</span>
            </Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator className="bg-sidebar-border/80" />
          <DropdownMenuItem
            onClick={() => void signOut()}
            className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-destructive transition-colors hover:bg-destructive/15 hover:text-destructive focus:bg-destructive/15 focus:text-destructive"
          >
            <LogOut className="size-4" />
            <span>Sign Out</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function AdminSidebarNav({
  collapsed = false,
  onToggleCollapse,
  onNavigate,
}: {
  collapsed?: boolean;
  onToggleCollapse?: (() => void) | undefined;
  onNavigate?: (() => void) | undefined;
}) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  // Only the modules this role may open (Phase 1.3.1; the API enforces the same permissions).
  const can = useCan();
  const sections = useMemo(() => visibleAdminNavSections(can), [can]);

  // Sections start collapsed, except the one holding the current page.
  const [open, setOpen] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(
      adminNavSections.map((s) => [s.label, s.items.some((i) => isItemActive(i, pathname))]),
    ),
  );

  // Reveal the section of a page reached from elsewhere (tabs, links, back button).
  const prevPath = useRef(pathname);
  useEffect(() => {
    if (prevPath.current === pathname) return;
    prevPath.current = pathname;
    const section = adminNavSections.find((s) => s.items.some((i) => isItemActive(i, pathname)));
    if (section)
      setOpen((prev) => (prev[section.label] ? prev : { ...prev, [section.label]: true }));
  }, [pathname]);

  return (
    <aside
      className="flex h-full select-none flex-col bg-sidebar text-sidebar-foreground"
      aria-label="Admin navigation"
    >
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
            className="ml-auto hidden cursor-pointer rounded-lg p-1.5 text-sidebar-muted outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring lg:block"
          >
            <PanelLeftClose className="size-4" />
          </button>
        ) : null}
      </div>

      {onToggleCollapse && collapsed ? (
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label="Expand sidebar"
          className="mx-auto mt-3 hidden cursor-pointer rounded-lg p-1.5 text-sidebar-muted outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring lg:block"
        >
          <PanelLeftOpen className="size-4" />
        </button>
      ) : null}

      <nav
        className={cn("flex-1 overflow-y-auto scrollbar-slim py-3", collapsed ? "px-1.5" : "px-3")}
        aria-label="Main Navigation Menu"
      >
        {sections.map((section) => (
          <AdminSidebarSection
            key={section.label}
            section={section}
            currentPath={pathname}
            collapsed={collapsed}
            isOpen={open[section.label] ?? false}
            onToggle={() => setOpen((prev) => ({ ...prev, [section.label]: !prev[section.label] }))}
            onNavigate={onNavigate}
          />
        ))}
      </nav>

      <AdminSidebarFooter collapsed={collapsed} currentPath={pathname} onNavigate={onNavigate} />
    </aside>
  );
}
