import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronsUpDown, HelpCircle, LogOut, Settings, Sliders, User } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { SIGN_OUT_UNCONFIRMED } from "@/lib/apiSession";
import { signOutSuperAdmin, superAdminIdentity } from "@/lib/superAdminAuth";
import { cn } from "@/lib/utils";
import { currentUser, roleLabels } from "@/lib/roles";
import { initials } from "@/lib/format";
import { bottomNavItems, type NavItem } from "@/config/navigation";
import { SidebarParentItem } from "./SidebarParentItem";

interface SidebarProfileProps {
  collapsed: boolean;
  currentPath: string;
  onNavigate?: (() => void) | undefined;
}

export function SidebarProfile({ collapsed, currentPath, onNavigate }: SidebarProfileProps) {
  const navigate = useNavigate();
  const [helpOpen, setHelpOpen] = useState(false);
  const me = superAdminIdentity(currentUser);

  async function handleSignOut() {
    onNavigate?.();
    const ended = signOutSuperAdmin();
    await navigate({ to: "/admin" });
    // Stage 1.3.5: say so when the server couldn't confirm the sign-out.
    if (!(await ended)) toast.warning(SIGN_OUT_UNCONFIRMED);
  }

  const helpItem: NavItem = bottomNavItems[0] ?? {
    title: "Help & Support",
    label: "Help & Support",
    icon: HelpCircle,
    path: "/help",
  };

  return (
    <div className="shrink-0 border-t border-sidebar-border bg-sidebar p-3">
      {/* BOTTOM: Help & Support Expandable Menu */}
      <div className="mb-2">
        <SidebarParentItem
          item={helpItem}
          currentPath={currentPath}
          isOpen={helpOpen}
          collapsed={collapsed}
          onToggle={() => setHelpOpen((prev) => !prev)}
          onNavigate={onNavigate}
        />
      </div>

      {/* User Profile Card & Dropdown Menu */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="User account menu"
            className={cn(
              "group flex w-full items-center gap-3 rounded-lg border border-transparent p-1.5 text-left transition-colors hover:bg-sidebar-accent outline-none select-none",
              "focus-visible:ring-2 focus-visible:ring-sidebar-ring",
              collapsed && "justify-center border-0 bg-transparent p-0 hover:bg-transparent",
            )}
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sidebar-active text-xs font-semibold text-sidebar-active-foreground">
              {initials(me.name)}
            </span>

            {!collapsed ? (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-sidebar-foreground">
                    {me.name}
                  </span>
                  <span className="block truncate text-xs text-sidebar-muted">
                    {roleLabels[currentUser.role]}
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
            <div className="flex items-center gap-2.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-sidebar-primary text-xs font-bold text-sidebar-primary-foreground">
                {initials(me.name)}
              </span>
              <div className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold text-sidebar-foreground">
                  {me.name}
                </span>
                <span className="block truncate text-[11px] font-normal text-sidebar-muted">
                  {me.email}
                </span>
              </div>
            </div>
            <div className="mt-2 inline-flex items-center rounded-full bg-sidebar-primary/20 px-2 py-0.5 text-[10px] font-medium text-sidebar-primary">
              {roleLabels[currentUser.role]}
            </div>
          </DropdownMenuLabel>

          <DropdownMenuSeparator className="bg-sidebar-border/80" />

          <DropdownMenuItem asChild>
            <Link
              to="/settings"
              onClick={onNavigate}
              className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus:bg-sidebar-accent focus:text-sidebar-foreground"
            >
              <User className="size-4" />
              <span>Profile</span>
            </Link>
          </DropdownMenuItem>

          <DropdownMenuItem asChild>
            <Link
              to="/settings"
              onClick={onNavigate}
              className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus:bg-sidebar-accent focus:text-sidebar-foreground"
            >
              <Settings className="size-4" />
              <span>Account Settings</span>
            </Link>
          </DropdownMenuItem>

          <DropdownMenuItem asChild>
            <Link
              to="/settings"
              onClick={onNavigate}
              className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus:bg-sidebar-accent focus:text-sidebar-foreground"
            >
              <Sliders className="size-4" />
              <span>Preferences</span>
            </Link>
          </DropdownMenuItem>

          <DropdownMenuItem asChild>
            <Link
              to="/help"
              onClick={onNavigate}
              className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus:bg-sidebar-accent focus:text-sidebar-foreground"
            >
              <HelpCircle className="size-4" />
              <span>Help & Support</span>
            </Link>
          </DropdownMenuItem>

          <DropdownMenuSeparator className="bg-sidebar-border/80" />

          <DropdownMenuItem
            onClick={() => void handleSignOut()}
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
