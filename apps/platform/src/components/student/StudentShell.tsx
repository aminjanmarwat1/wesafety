import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Bell,
  ChevronsUpDown,
  Loader2,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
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
import { BrandMark } from "@/components/layout/Sidebar";
import { SidebarParentItem } from "@/components/layout/sidebar/SidebarParentItem";
import { isItemActive, type NavItem } from "@/config/navigation";
import { studentHelpItem, studentNavSections } from "@/config/studentNavigation";
import { useStudentProfile } from "@/hooks/useStudentPortal";
import { useUnreadNotificationCount } from "@/hooks/useNotifications";
import { initials } from "@/lib/format";
import { getStudentSession, signOutStudent, type StudentSession } from "@/lib/studentAuth";
import { SIGN_OUT_UNCONFIRMED } from "@/lib/apiSession";
import { onSessionChanged } from "@/lib/sessionEvents";
import { restoreSession } from "@/lib/sessionRestore";
import { isPasswordChangeRequired } from "@/lib/passwordChange";
import { deniedRedirect } from "@/lib/portalAuth";
import { cn } from "@/lib/utils";

function StudentSidebar({
  session,
  collapsed = false,
  onToggleCollapse,
  onNavigate,
  onSignOut,
  unread = 0,
  photo = null,
}: {
  session: StudentSession;
  collapsed?: boolean;
  onToggleCollapse?: (() => void) | undefined;
  onNavigate?: (() => void) | undefined;
  onSignOut: () => void;
  unread?: number;
  photo?: string | null;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // Same section component as the other portals. The learner has only a handful of modules,
  // so every section starts open; a section can still be folded away.
  const [open, setOpen] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(studentNavSections.map((s) => [s.label, true])),
  );
  // Re-open a folded section when you arrive at one of its pages from elsewhere.
  const prevPath = useRef(pathname);
  useEffect(() => {
    if (prevPath.current === pathname) return;
    prevPath.current = pathname;
    const section = studentNavSections.find((s) => s.items.some((i) => isItemActive(i, pathname)));
    if (section)
      setOpen((prev) => (prev[section.label] ? prev : { ...prev, [section.label]: true }));
  }, [pathname]);
  const withBadge = (i: NavItem): NavItem =>
    i.path === "/student/notifications" && unread
      ? { ...i, badge: unread > 99 ? "99+" : String(unread) }
      : i;

  return (
    <aside
      className="flex h-full select-none flex-col bg-sidebar text-sidebar-foreground"
      aria-label="Learner navigation"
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
        {studentNavSections.map((section) => (
          <AdminSidebarSection
            key={section.label}
            section={{ ...section, items: section.items.map(withBadge) }}
            currentPath={pathname}
            collapsed={collapsed}
            isOpen={open[section.label] ?? true}
            onToggle={() => setOpen((prev) => ({ ...prev, [section.label]: !prev[section.label] }))}
            onNavigate={onNavigate}
          />
        ))}
      </nav>

      <div className="shrink-0 border-t border-sidebar-border bg-sidebar p-3">
        <div className="mb-2">
          <SidebarParentItem
            item={studentHelpItem}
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
              {photo ? (
                <img src={photo} alt="" className="size-8 shrink-0 rounded-full object-cover" />
              ) : (
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-semibold text-primary">
                  {initials(session.name)}
                </span>
              )}
              {!collapsed ? (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-sidebar-foreground">
                      {session.name}
                    </span>
                    <span className="block truncate text-xs text-sidebar-muted">
                      Learner{session.studentId ? ` · ${session.studentId}` : ""}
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
            </DropdownMenuLabel>
            <DropdownMenuSeparator className="bg-sidebar-border/80" />
            <DropdownMenuItem
              asChild
              className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium"
            >
              <Link to="/student/profile" onClick={onNavigate}>
                <UserRound className="size-4" />
                My profile
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem
              asChild
              className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium"
            >
              <Link to="/student/settings" onClick={onNavigate}>
                <Settings className="size-4" />
                Settings
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator className="bg-sidebar-border/80" />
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

const ALL_ITEMS = [...studentNavSections.flatMap((s) => s.items), studentHelpItem];

/**
 * Layout for the learner portal. The API session is an HttpOnly cookie and a display copy
 * lives in browser storage, so the guard runs on the client: until it has checked, only a loader shows.
 */
export function StudentShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [session, setSession] = useState<StudentSession | null>(null);
  // Inside a course the player needs the width, so the sidebar starts as an icon rail
  // there, until the learner chooses otherwise.
  const inPlayer = /^\/student\/courses\/[^/]+/.test(pathname);
  const [collapsedChoice, setCollapsedChoice] = useState<boolean | null>(null);
  const collapsed = collapsedChoice ?? inPlayer;
  const setCollapsed = (update: (v: boolean) => boolean) => setCollapsedChoice(update(collapsed));
  const [mobileOpen, setMobileOpen] = useState(false);
  const unread = useUnreadNotificationCount().data ?? 0;
  const photo = useStudentProfile().data?.photo ?? null;

  useEffect(() => {
    let active = true;
    // Stage 1.3.5: with no local copy, ask the API first — a session opened in another tab still counts.
    void restoreSession().then(() => {
      if (!active) return;
      const current = getStudentSession();
      // A reset password must be replaced first (deniedRedirect sends them to /change-password).
      if (current && !isPasswordChangeRequired()) setSession(current);
      else {
        // Signed in as another role → back to your own dashboard; otherwise the shared sign-in.
        const { to, denied } = deniedRedirect("student");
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

  // Stage 1.3.5: a refreshed copy (GET /api/auth/me on focus or after a refused request) updates the
  // portal at once.
  useEffect(
    () =>
      onSessionChanged(() => {
        const next = getStudentSession();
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
    const ended = signOutStudent();
    await navigate({ to: "/login" });
    if (await ended) toast.info("You've signed out of the learner portal.");
    else toast.warning(SIGN_OUT_UNCONFIRMED); // Stage 1.3.5: the server couldn't confirm it
  }

  const current = ALL_ITEMS.find((i) => isItemActive(i, pathname));

  return (
    <TooltipProvider delayDuration={200}>
      <div className="min-h-screen bg-background">
        <aside
          className={cn(
            "app-nav fixed inset-y-0 left-0 z-40 hidden border-r border-sidebar-border transition-[width] duration-200 ease-out lg:block print:hidden",
            collapsed ? "w-[72px]" : "w-64",
          )}
        >
          <StudentSidebar
            session={session}
            collapsed={collapsed}
            onToggleCollapse={() => setCollapsed((v) => !v)}
            onSignOut={() => void signOut()}
            unread={unread}
            photo={photo}
          />
        </aside>

        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetContent side="left" className="app-nav w-72 border-sidebar-border bg-sidebar p-0">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <StudentSidebar
              session={session}
              onNavigate={() => setMobileOpen(false)}
              onSignOut={() => void signOut()}
              unread={unread}
              photo={photo}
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
              <span className="text-muted-foreground">Learner</span>
              {current ? (
                <>
                  <span className="mx-1.5 text-subtle-foreground/70">/</span>
                  <span className="font-medium text-foreground" aria-current="page">
                    {current.title}
                  </span>
                </>
              ) : null}
            </nav>
            <Button asChild variant="ghost" size="icon" className="relative text-muted-foreground">
              <Link
                to="/student/notifications"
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
          </header>
          <main className="min-w-0 flex-1">{children}</main>
        </div>
      </div>
    </TooltipProvider>
  );
}
