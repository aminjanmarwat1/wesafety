import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { HelpCircle, Loader2, LogOut, Menu, Settings, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { HeaderSearch } from "@/components/layout/HeaderSearch";
import { adminHelpItem, canOpenAdminPath, visibleAdminNavSections } from "@/config/adminNavigation";
import { getAdminSession, signOutAdmin, type AdminSession } from "@/lib/adminAuth";
import { SIGN_OUT_UNCONFIRMED } from "@/lib/apiSession";
import { restoreSession } from "@/lib/sessionRestore";
import { isPasswordChangeRequired } from "@/lib/passwordChange";
import { currentCan } from "@/lib/permissions";
import { onSessionChanged } from "@/lib/sessionEvents";
import { deniedRedirect } from "@/lib/portalAuth";
import { AdminAccessDenied } from "./AdminAccessDenied";
import { toast } from "sonner";
import { labelize } from "@/lib/format";
import { cn } from "@/lib/utils";
import { BreadcrumbContext } from "./breadcrumbContext";
import { ModuleTabs } from "./ModuleTabs";
import { NotificationBell } from "./notifications/NotificationBell";
import { ProfileAvatar } from "./profile/ProfileAvatar";
import { AdminSidebarNav } from "./sidebar/AdminSidebar";
import { useAdminProfile } from "@/hooks/useAdminProfile";
import { useAdminSettings } from "@/hooks/useAdminSettings";
import { useNotificationSound } from "@/hooks/useNotificationSound";
import { useDisplayPreferences } from "./settings/useDisplayPreferences";

function displayName(email: string) {
  return (email.split("@")[0] ?? email)
    .split(/[._-]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function AdminUserMenu({ session }: { session: AdminSession }) {
  const navigate = useNavigate();
  const profile = useAdminProfile();
  const name = profile.data?.name ?? displayName(session.email);

  async function handleSignOut() {
    const ended = signOutAdmin();
    await navigate({ to: "/login" });
    // Stage 1.3.5: say so when the server couldn't confirm the sign-out.
    if (!(await ended)) toast.warning(SIGN_OUT_UNCONFIRMED);
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-2 rounded-full p-0.5 outline-none transition-colors hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/20 xl:pr-2.5"
        >
          <ProfileAvatar name={name} photo={profile.data?.photo} className="size-8 text-xs" />
          <span className="hidden min-w-0 text-left xl:block">
            <span className="block truncate text-[13px] font-medium leading-4 text-foreground">
              {name}
            </span>
            <span className="block truncate text-[11px] leading-4 text-muted-foreground">
              Admin
            </span>
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>
          <span className="block text-sm font-medium">{name}</span>
          <span className="block text-xs font-normal text-muted-foreground">{session.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/admin/profile">
            <UserRound className="size-4" />
            My profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/admin/settings">
            <Settings className="size-4" />
            Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => void handleSignOut()}
          className="text-destructive focus:text-destructive"
        >
          <LogOut className="size-4" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Layout for signed-in Admin pages. The API session is an HttpOnly cookie and a display
 * copy lives in browser storage, so the guard runs on the client: until it has checked, only a loader renders.
 */
export function AdminShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [session, setSession] = useState<AdminSession | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  // Stage 1.3.5: only once the guard has confirmed an Admin session (see useAdminSettings).
  const settings = useAdminSettings(session !== null);
  useDisplayPreferences(settings.data?.settings.display);
  useNotificationSound();

  // Pages can name their record segment (e.g. a course title) via useBreadcrumbLabel.
  const [labels, setLabels] = useState<Record<string, string>>({});
  const setLabel = useCallback((segment: string, label: string | null) => {
    setLabels((prev) => {
      if (label === null) {
        const next = { ...prev };
        delete next[segment];
        return next;
      }
      return prev[segment] === label ? prev : { ...prev, [segment]: label };
    });
  }, []);
  const breadcrumbValue = useMemo(() => ({ labels, setLabel }), [labels, setLabel]);

  // Permission-based access (Phase 1.3.1): Support, Finance and Marketing share this portal with
  // Admin, each limited to its own modules. Read from the session copy this shell waits for, so
  // nothing renders before it is known. UI only — the API answers 403 to the same requests.
  const can = useMemo(() => (session ? currentCan() : () => false), [session]);
  const searchGroups = useMemo(
    () => [...visibleAdminNavSections(can), { label: "Help", items: [adminHelpItem] }],
    [can],
  );
  const pageAllowed = canOpenAdminPath(pathname, can);

  // "/admin/students/STU-10245/edit" → Students › Ayesha Javed › Edit (earlier ones link back).
  const segments = pathname.split("/").filter(Boolean);
  const crumbs = segments.slice(1).map((segment, index) => ({
    label:
      labels[segment] ??
      (/^[A-Z]+-\d+$/.test(segment) ? segment : labelize(segment.replace(/-/g, "_"))),
    href: `/${segments.slice(0, index + 2).join("/")}`,
  }));

  useEffect(() => {
    let active = true;
    // Stage 1.3.5: with no local copy, ask the API first — a session opened in another tab still counts.
    void restoreSession().then(() => {
      if (!active) return;
      const current = getAdminSession();
      // A reset password must be replaced first (deniedRedirect sends them to /change-password).
      if (current && !isPasswordChangeRequired()) setSession(current);
      else {
        // Signed in as another role → back to your own dashboard; otherwise the shared sign-in.
        const { to, denied } = deniedRedirect("admin");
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

  // Stage 1.3.4: a refreshed session copy (e.g. after the Super Admin changed this role's permissions)
  // updates the menus and the page guard right away, without a reload.
  useEffect(
    () =>
      onSessionChanged(() => {
        const next = getAdminSession();
        if (next) setSession(next);
      }),
    [],
  );

  if (!session) {
    return (
      <div className="grid min-h-screen place-items-center bg-background" aria-busy="true">
        <Loader2
          className="size-5 animate-spin text-muted-foreground"
          aria-label="Checking your session"
        />
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={200}>
      <div className="min-h-screen bg-background">
        <aside
          className={cn(
            "app-nav fixed inset-y-0 left-0 z-40 hidden border-r border-sidebar-border transition-[width] duration-200 ease-out lg:block print:hidden",
            collapsed ? "w-[72px]" : "w-64",
          )}
        >
          <AdminSidebarNav
            collapsed={collapsed}
            onToggleCollapse={() => setCollapsed((value) => !value)}
          />
        </aside>

        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetContent side="left" className="app-nav w-72 border-sidebar-border bg-sidebar p-0">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <AdminSidebarNav onNavigate={() => setMobileOpen(false)} />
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
              <span className="text-muted-foreground">Admin</span>
              {crumbs.map((crumb, index) => {
                const last = index === crumbs.length - 1;
                return (
                  <span key={crumb.href}>
                    <span className="mx-1.5 text-subtle-foreground/70">/</span>
                    {last ? (
                      <span className="font-medium text-foreground" aria-current="page">
                        {crumb.label}
                      </span>
                    ) : (
                      <Link
                        to={crumb.href as "/admin/dashboard"}
                        className="rounded-sm text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                      >
                        {crumb.label}
                      </Link>
                    )}
                  </span>
                );
              })}
            </nav>
            <HeaderSearch groups={searchGroups} className="md:w-72" />
            <div className="flex items-center gap-0.5">
              <Button asChild variant="ghost" size="icon" className="text-muted-foreground">
                <Link to="/admin/help" aria-label="Help and support" title="Help & Support">
                  <HelpCircle className="size-[18px]" />
                </Link>
              </Button>
              <NotificationBell />
              <AdminUserMenu session={session} />
            </div>
          </header>
          <main className="min-w-0 flex-1">
            <BreadcrumbContext.Provider value={breadcrumbValue}>
              {pageAllowed ? (
                <>
                  <ModuleTabs />
                  {children}
                </>
              ) : (
                <AdminAccessDenied />
              )}
            </BreadcrumbContext.Provider>
          </main>
        </div>
      </div>
    </TooltipProvider>
  );
}
