import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { Bell, HelpCircle, LogOut, Menu, Settings, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/common/states";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { bottomNavItems, navSections } from "@/config/navigation";
import { signOutSuperAdmin, superAdminIdentity } from "@/lib/superAdminAuth";
import { SIGN_OUT_UNCONFIRMED } from "@/lib/apiSession";
import { currentUser, roleLabels } from "@/lib/roles";
import { initials, labelize } from "@/lib/format";
import { useNotificationActions, useNotificationSummary } from "@/hooks/useNotifications";
import { relativeTime } from "@/components/admin/notifications/notificationMeta";
import { HeaderSearch } from "./HeaderSearch";

function useCrumbs() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const segments = pathname.split("/").filter(Boolean);
  const match = navSections
    .flatMap((section) => section.items.map((item) => ({ ...item, section: section.label })))
    .find((item) => item.path === pathname);

  // A module's own page shows just its name (e.g. /admin/team → "Team", not "Admin / Team").
  const crumbs = match
    ? [{ label: match.label ?? match.title }]
    : segments.map((segment) => ({ label: labelize(segment.replace(/-/g, "_")) }));

  const section = match?.section ?? "Overview";
  return { crumbs, section: section.charAt(0) + section.slice(1).toLowerCase() };
}

export function Breadcrumb() {
  const { crumbs, section } = useCrumbs();
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1.5 text-[13px]">
        <li className="shrink-0">
          <Link
            to="/dashboard"
            className="text-muted-foreground transition-colors hover:text-foreground"
          >
            {section}
          </Link>
        </li>
        {crumbs.map((crumb, index) => (
          <li key={`${crumb.label}-${index}`} className="flex min-w-0 items-center gap-1.5">
            <span className="shrink-0 text-subtle-foreground/70">/</span>
            <span
              className={
                index === crumbs.length - 1
                  ? "truncate font-medium text-foreground"
                  : "truncate text-muted-foreground"
              }
            >
              {crumb.label}
            </span>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function NotificationMenu() {
  const navigate = useNavigate();
  const summary = useNotificationSummary(6);
  const { setRead } = useNotificationActions();
  const unread = summary.data?.unreadCount ?? 0;
  const latest = summary.error ? [] : (summary.data?.latest ?? []);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={
            summary.error
              ? "Notifications unavailable"
              : !summary.loading && unread
                ? `Notifications, ${unread} unread`
                : "Notifications"
          }
        >
          <Bell className="size-[18px]" />
          {!summary.loading && !summary.error && unread > 0 ? (
            <span className="absolute right-1.5 top-1.5 grid size-3.5 place-items-center rounded-full bg-primary text-[9px] font-semibold text-primary-foreground ring-2 ring-background">
              {unread > 9 ? "9+" : unread}
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="text-sm font-semibold">Notifications</p>
          <span className="text-xs text-muted-foreground">
            {summary.loading ? "Loading…" : summary.error ? "Unavailable" : `${unread} unread`}
          </span>
        </div>
        <ul className="max-h-80 overflow-y-auto scrollbar-slim">
          {summary.error ? (
            <li className="px-4 py-4">
              <ErrorState title="We couldn't load notifications" onRetry={summary.refetch} />
            </li>
          ) : latest.length === 0 ? (
            <li className="px-4 py-8 text-center text-sm text-muted-foreground">
              {summary.loading ? "Loading…" : "You're all caught up."}
            </li>
          ) : null}
          {latest.map((item) => (
            <li
              key={item.id}
              className="flex cursor-pointer gap-3 border-b border-border/60 px-4 py-3 last:border-0 hover:bg-surface"
              onClick={() => {
                if (!item.isRead)
                  void setRead([item.id], true).catch(() =>
                    toast.error("Couldn't mark the notification as read. Try again."),
                  );
                if (item.actionUrl) void navigate({ href: item.actionUrl });
              }}
            >
              <span
                className={
                  !item.isRead
                    ? "mt-1.5 size-2 shrink-0 rounded-full bg-primary"
                    : "mt-1.5 size-2 shrink-0"
                }
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">{item.title}</span>
                <span className="block text-xs text-muted-foreground">{item.message}</span>
                <span className="mt-0.5 block text-[11px] text-muted-foreground/80">
                  {relativeTime(item.createdAt)}
                </span>
              </span>
            </li>
          ))}
        </ul>
        <div className="p-2">
          <Button asChild variant="ghost" size="sm" className="w-full">
            <Link to="/notifications">View all notifications</Link>
          </Button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function UserMenu() {
  const navigate = useNavigate();
  const me = superAdminIdentity(currentUser);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-2 rounded-full p-0.5 pr-0.5 outline-none transition-colors hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/20 xl:pr-2.5"
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-semibold text-primary">
            {initials(me.name)}
          </span>
          <span className="hidden min-w-0 text-left xl:block">
            <span className="block truncate text-[13px] font-medium leading-4 text-foreground">
              {me.name}
            </span>
            <span className="block truncate text-[11px] leading-4 text-muted-foreground">
              {roleLabels[currentUser.role]}
            </span>
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>
          <span className="block text-sm font-medium">{me.name}</span>
          <span className="block text-xs font-normal text-muted-foreground">{me.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/settings" search={{ tab: "security" }}>
            <User className="size-4" />
            Account security
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/settings">
            <Settings className="size-4" />
            Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            const ended = signOutSuperAdmin();
            // Stage 1.3.5: say so when the server couldn't confirm the sign-out.
            void navigate({ to: "/admin" }).then(async () => {
              if (!(await ended)) toast.warning(SIGN_OUT_UNCONFIRMED);
            });
          }}
          className="text-destructive focus:text-destructive"
        >
          <LogOut className="size-4" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const SEARCH_GROUPS = [
  ...navSections.map((s) => ({
    label: s.label.charAt(0) + s.label.slice(1).toLowerCase(),
    items: s.items,
  })),
  { label: "Help", items: bottomNavItems },
];

export function Header({ onOpenMobileNav }: { onOpenMobileNav: () => void }) {
  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border/80 bg-background/85 px-4 backdrop-blur-md sm:px-8 lg:px-10">
      <Button
        variant="ghost"
        size="icon"
        className="-ml-2 lg:hidden"
        onClick={onOpenMobileNav}
        aria-label="Open navigation"
      >
        <Menu className="size-[18px]" />
      </Button>
      <div className="min-w-0 flex-1">
        <Breadcrumb />
      </div>
      <HeaderSearch groups={SEARCH_GROUPS} placeholder="Search pages…" className="md:w-72" />
      <div className="flex items-center gap-0.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button asChild variant="ghost" size="icon" className="text-muted-foreground">
              <Link to="/help" aria-label="Help and support">
                <HelpCircle className="size-[18px]" />
              </Link>
            </Button>
          </TooltipTrigger>
          <TooltipContent>Help &amp; Support</TooltipContent>
        </Tooltip>
        <NotificationMenu />
        <UserMenu />
      </div>
    </header>
  );
}
