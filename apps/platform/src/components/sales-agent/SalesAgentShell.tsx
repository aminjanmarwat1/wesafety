import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Bell,
  ChevronsUpDown,
  LifeBuoy,
  Loader2,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldAlert,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AdminSidebarSection } from "@/components/admin/sidebar/AdminSidebar";
import { EmptyState } from "@/components/common/states";
import { BrandMark } from "@/components/layout/Sidebar";
import { SidebarParentItem } from "@/components/layout/sidebar/SidebarParentItem";
import { canOpenAdminItem } from "@/config/adminNavigation";
import { isItemActive, type NavItem } from "@/config/navigation";
import { salesAgentHelpItem, salesAgentNavSections } from "@/config/salesAgentNavigation";
import { useSalesMeta } from "@/hooks/useSalesAgentPortal";
import { useUnreadNotificationCount } from "@/hooks/useNotifications";
import { AgentAvatar } from "./profile/AgentAvatar";
import { useSalesDisplayPreferences } from "./useSalesPreferences";
import {
  getSalesAgentSession,
  signOutSalesAgent,
  type SalesAgentSession,
} from "@/lib/salesAgentAuth";
import { isPasswordChangeRequired } from "@/lib/passwordChange";
import { currentCan } from "@/lib/permissions";
import { onSessionChanged } from "@/lib/sessionEvents";
import { deniedRedirect } from "@/lib/portalAuth";
import { SIGN_OUT_UNCONFIRMED } from "@/lib/apiSession";
import { restoreSession } from "@/lib/sessionRestore";
import { cn } from "@/lib/utils";

function SalesAgentSidebar({
  session,
  can,
  collapsed = false,
  onToggleCollapse,
  onNavigate,
  onSignOut,
}: {
  session: SalesAgentSession;
  can: (permission: string) => boolean;
  collapsed?: boolean;
  onToggleCollapse?: (() => void) | undefined;
  onNavigate?: (() => void) | undefined;
  onSignOut: () => void;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const unread = useUnreadNotificationCount().data ?? 0;
  // Sections start collapsed, except the one holding the current page (as in Admin).
  const [open, setOpen] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(
      salesAgentNavSections.map((s) => [s.label, s.items.some((i) => isItemActive(i, pathname))]),
    ),
  );
  // Reveal the section of a page reached from elsewhere (links, tabs, back button).
  const prevPath = useRef(pathname);
  useEffect(() => {
    if (prevPath.current === pathname) return;
    prevPath.current = pathname;
    const section = salesAgentNavSections.find((s) =>
      s.items.some((i) => isItemActive(i, pathname)),
    );
    if (section)
      setOpen((prev) => (prev[section.label] ? prev : { ...prev, [section.label]: true }));
  }, [pathname]);
  // Only the modules this role may open (Stage 1.3.4; the API enforces the same permissions).
  const sections = salesAgentNavSections
    .map((s) => ({ ...s, items: s.items.filter((i) => canOpenAdminItem(i, can)) }))
    .filter((s) => s.items.length > 0);
  const withBadge = (item: NavItem): NavItem =>
    item.path === "/sales-agent/notifications" && unread
      ? { ...item, badge: unread > 99 ? "99+" : String(unread) }
      : item;

  return (
    <aside
      className="flex h-full select-none flex-col bg-sidebar text-sidebar-foreground"
      aria-label="Sales Agent navigation"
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
            className="ml-auto hidden cursor-pointer rounded-lg p-1.5 text-sidebar-muted outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring lg:block"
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
          className="mx-auto mt-3 hidden cursor-pointer rounded-lg p-1.5 text-sidebar-muted outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring lg:block"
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
            section={{ ...section, items: section.items.map(withBadge) }}
            currentPath={pathname}
            collapsed={collapsed}
            isOpen={open[section.label] ?? false}
            onToggle={() => setOpen((prev) => ({ ...prev, [section.label]: !prev[section.label] }))}
            onNavigate={onNavigate}
          />
        ))}
      </nav>

      <div className="shrink-0 border-t border-sidebar-border bg-sidebar p-3">
        <div className="mb-2">
          <SidebarParentItem
            item={salesAgentHelpItem}
            currentPath={pathname}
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
                "group flex w-full items-center gap-3 rounded-lg p-1.5 text-left outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                collapsed && "justify-center p-0 hover:bg-transparent",
              )}
            >
              <AgentAvatar name={session.name} className="size-8 text-xs" />
              {!collapsed ? (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-sidebar-foreground">
                      {session.name}
                    </span>
                    <span className="block truncate text-xs text-sidebar-muted">
                      Sales Agent{session.region ? ` · ${session.region}` : ""}
                    </span>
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
              <span className="block truncate text-xs font-semibold">{session.name}</span>
              <span className="block truncate text-[11px] font-normal text-sidebar-muted">
                {session.email}
              </span>
              {session.agentId ? (
                <span className="mt-2 inline-flex items-center rounded-full bg-sidebar-active px-2 py-0.5 text-[10px] font-medium text-sidebar-active-foreground">
                  {session.agentId}
                </span>
              ) : null}
            </DropdownMenuLabel>
            <DropdownMenuSeparator className="bg-sidebar-border/80" />
            <DropdownMenuItem
              asChild
              className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium"
            >
              <Link to="/sales-agent/profile" onClick={onNavigate}>
                <UserRound className="size-4" />
                My profile
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem
              asChild
              className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium"
            >
              <Link to="/sales-agent/settings" onClick={onNavigate}>
                <Settings className="size-4" />
                Settings
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={onSignOut}
              className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-destructive focus:bg-destructive/10 focus:text-destructive"
            >
              <LogOut className="size-4" />
              Sign Out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </aside>
  );
}

const ALL_ITEMS = [...salesAgentNavSections.flatMap((s) => s.items), salesAgentHelpItem];

/** A Sales Agent page the role's permissions don't open (Stage 1.3.4). UI only: the API refuses it too. */
function SalesAccessDenied() {
  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-10 sm:px-8 lg:px-10" role="alert">
      <div className="rounded-xl border border-border bg-card">
        <EmptyState
          icon={<ShieldAlert className="size-5 text-destructive" />}
          title="You don't have access to this page"
          description="Your role doesn't include permission for this module. Ask a Super Admin if you need access."
          action={
            <Button asChild variant="outline">
              <Link to="/sales-agent/profile">Go to your profile</Link>
            </Button>
          }
        />
      </div>
    </div>
  );
}

/**
 * Layout for the Sales Agent portal. The API session is an HttpOnly cookie and a display
 * copy lives in browser storage, so the guard runs on the client: until it has checked, only a loader shows.
 */
export function SalesAgentShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [session, setSession] = useState<SalesAgentSession | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const unreadCount = useUnreadNotificationCount(); // Settings → Display: theme and table density apply to the page; compact mode = icon rail.
  const { compact } = useSalesDisplayPreferences();
  // Courses, rate and batches are used by most forms — load them once for the session.
  useSalesMeta();
  useEffect(() => setCollapsed(compact), [compact]);
  const unread = unreadCount.data ?? 0;

  useEffect(() => {
    let active = true;
    // Stage 1.3.5: with no local copy, ask the API first — a session opened in another tab still counts.
    void restoreSession().then(() => {
      if (!active) return;
      const current = getSalesAgentSession();
      // A reset password must be replaced first (deniedRedirect sends them to /change-password).
      if (current && !isPasswordChangeRequired()) setSession(current);
      else {
        // Signed in as another role → back to your own dashboard; otherwise the shared sign-in.
        const { to, denied } = deniedRedirect("salesAgent");
        // Toast after the move, so it shows in the destination portal (not the one unmounting).
        void navigate({ to: to as "/", replace: true }).then(() => {
          if (denied) toast.error("You don't have access to that page.");
        });
      }
    });
    return () => {
      active = false;
    };
  }, [navigate]);

  // Stage 1.3.4: menus and the page guard follow the session's permissions, re-read when it changes.
  const can = useMemo(() => (session ? currentCan() : () => false), [session]);
  useEffect(
    () =>
      onSessionChanged(() => {
        const next = getSalesAgentSession();
        if (next) setSession(next);
      }),
    [],
  );

  if (!session)
    return (
      <div className="grid min-h-screen place-items-center bg-background" aria-busy="true">
        <Loader2
          className="size-5 animate-spin text-muted-foreground"
          aria-label="Checking your session"
        />
      </div>
    );

  async function signOut() {
    setMobileOpen(false);
    const ended = signOutSalesAgent();
    await navigate({ to: "/login" });
    if (await ended) toast.info("You've signed out of the Sales Agent portal.");
    else toast.warning(SIGN_OUT_UNCONFIRMED); // Stage 1.3.5: the server couldn't confirm it
  }

  const current = ALL_ITEMS.find((i) => isItemActive(i, pathname));
  const pageAllowed = !current || canOpenAdminItem(current, can);

  return (
    <TooltipProvider delayDuration={200}>
      <div className="min-h-screen bg-background">
        <aside
          className={cn(
            "app-nav fixed inset-y-0 left-0 z-40 hidden border-r border-sidebar-border transition-[width] duration-200 ease-out lg:block print:hidden",
            collapsed ? "w-[72px]" : "w-64",
          )}
        >
          <SalesAgentSidebar
            session={session}
            can={can}
            collapsed={collapsed}
            onToggleCollapse={() => setCollapsed((v) => !v)}
            onSignOut={() => void signOut()}
          />
        </aside>

        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetContent side="left" className="app-nav w-72 border-sidebar-border bg-sidebar p-0">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <SalesAgentSidebar
              session={session}
              can={can}
              onNavigate={() => setMobileOpen(false)}
              onSignOut={() => void signOut()}
            />
          </SheetContent>
        </Sheet>

        <div
          className={cn(
            "flex min-h-screen flex-col transition-[padding] duration-200 print:pl-0",
            collapsed ? "lg:pl-[72px]" : "lg:pl-64",
          )}
        >
          <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border/80 bg-background/85 px-4 backdrop-blur-md sm:px-8 lg:px-10 print:hidden">
            <Button
              variant="ghost"
              size="icon"
              className="-ml-2 lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
            >
              <Menu className="size-[18px]" />
            </Button>
            <nav aria-label="Breadcrumb" className="min-w-0 flex-1 truncate text-[13px]">
              <span className="text-muted-foreground">Sales Agent</span>
              {current ? (
                <>
                  <span className="mx-1.5 text-subtle-foreground/70">/</span>
                  <span className="font-medium text-foreground" aria-current="page">
                    {current.title}
                  </span>
                </>
              ) : null}
            </nav>
            <Button asChild variant="ghost" size="icon" className="text-muted-foreground">
              <Link to="/sales-agent/help" aria-label="Help & Support">
                <LifeBuoy className="size-[18px]" />
              </Link>
            </Button>
            <Button asChild variant="ghost" size="icon" className="relative text-muted-foreground">
              <Link
                to="/sales-agent/notifications"
                aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
              >
                <Bell className="size-[18px]" />
                {unread ? (
                  <span className="tabular absolute right-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-primary-foreground">
                    {unread > 9 ? "9+" : unread}
                  </span>
                ) : null}
              </Link>
            </Button>
            <span className="hidden items-center gap-2 rounded-full border border-border bg-card py-0.5 pl-0.5 pr-3 sm:inline-flex">
              <AgentAvatar name={session.name} className="size-7 text-[11px]" />
              <span className="text-[13px] font-medium">{session.name}</span>
            </span>
          </header>
          <main className="min-w-0 flex-1">{pageAllowed ? children : <SalesAccessDenied />}</main>
        </div>
      </div>
    </TooltipProvider>
  );
}
