import {
  Activity,
  BadgePercent,
  BarChart3,
  BellRing,
  BookOpen,
  ClipboardList,
  Coins,
  FileText,
  GraduationCap,
  HelpCircle,
  Inbox,
  LayoutDashboard,
  Link2,
  Megaphone,
  Receipt,
  Settings,
  ShoppingCart,
  Sparkles,
  UserRound,
  Users,
  UsersRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "@/lib/roles";

export type NavSubItem = {
  title: string;
  label?: string; // Backwards-compatible alias for title
  path: string;
  badge?: string;
  roles?: Role[];
};

export type NavItem = {
  title: string;
  label?: string; // Backwards-compatible alias for title
  path?: string;
  /** Also active anywhere under this prefix (a module whose pages are tabs). */
  match?: string;
  icon: LucideIcon;
  badge?: string;
  roles?: Role[];
  /**
   * Show the item only to users holding this permission (or any of these). UI visibility only —
   * the API enforces the same permission on every request.
   */
  permission?: string | readonly string[];
  children?: NavSubItem[];
};

export type NavSection = {
  label: string;
  items: NavItem[];
};

/**
 * Every section here is a single flat link to one page. Pages that used to be split
 * across several routes (All / Add / Filters / Settings / Rules ...) now hold all of
 * that as tabs inside one page — see each route's component for the tab list.
 */
export const navSections: NavSection[] = [
  {
    label: "MAIN",
    items: [{ title: "Dashboard", label: "Dashboard", icon: LayoutDashboard, path: "/dashboard" }],
  },
  {
    label: "MANAGEMENT",
    items: [
      { title: "Team", label: "Team", icon: UsersRound, path: "/admin/team" },
      { title: "Students", label: "Students", icon: GraduationCap, path: "/students" },
      { title: "Courses", label: "Courses", icon: BookOpen, path: "/courses" },
      { title: "Orders", label: "Orders", icon: ShoppingCart, path: "/orders" },
      { title: "Enrollments", label: "Enrollments", icon: ClipboardList, path: "/enrollments" },
    ],
  },
  {
    label: "PARTNERS",
    items: [
      { title: "Affiliates", label: "Affiliates", icon: Users, path: "/affiliates" },
      { title: "Marketing Materials", icon: FileText, path: "/materials" },
      { title: "Referrals", label: "Referrals", icon: Link2, path: "/referrals" },
      { title: "Sales Agents", label: "Sales Agents", icon: UserRound, path: "/sales-agents" },
    ],
  },
  {
    label: "FINANCIAL",
    items: [
      { title: "Commissions", label: "Commissions", icon: BadgePercent, path: "/commissions" },
      { title: "Wallets", label: "Wallets", icon: Wallet, path: "/wallets" },
      { title: "Payouts", label: "Payouts", icon: Coins, path: "/payouts" },
      { title: "Transactions", label: "Transactions", icon: Receipt, path: "/transactions" },
    ],
  },
  {
    label: "LOYALTY",
    items: [
      {
        title: "Loyalty",
        label: "Loyalty",
        icon: Sparkles,
        path: "/loyalty/points",
        match: "/loyalty",
      },
    ],
  },
  {
    label: "ANALYTICS",
    items: [
      { title: "Reports", label: "Reports", icon: FileText, path: "/reports" },
      { title: "Analytics", label: "Analytics", icon: BarChart3, path: "/analytics" },
    ],
  },
  {
    label: "COMMUNICATION",
    items: [
      // Stage 1.3.9: website enquiries (Super Admin only — the API refuses everyone else).
      { title: "Enquiries", label: "Enquiries", icon: Inbox, path: "/enquiries" },
      { title: "Notifications", label: "Notifications", icon: BellRing, path: "/notifications" },
      { title: "Announcements", label: "Announcements", icon: Megaphone, path: "/announcements" },
    ],
  },
  {
    label: "SYSTEM",
    items: [
      { title: "Settings", label: "Settings", icon: Settings, path: "/settings" },
      { title: "Audit Logs", label: "Audit Logs", icon: Activity, path: "/audit-logs" },
    ],
  },
];

export const bottomNavItems: NavItem[] = [
  { title: "Help & Support", label: "Help & Support", icon: HelpCircle, path: "/help" },
];

/** Role-aware navigation: each role can expose a different subset. */
export function getNavSections(role: Role): NavSection[] {
  return navSections
    .map((section) => ({
      ...section,
      items: section.items
        .filter((item) => !item.roles || item.roles.includes(role))
        .map((item) => ({
          ...item,
          ...(item.children
            ? {
                children: item.children.filter(
                  (child) => !child.roles || child.roles.includes(role),
                ),
              }
            : {}),
        })),
    }))
    .filter((section) => section.items.length > 0);
}

/** Check if a route path is active compared to current pathname. */
export function isPathActive(targetPath: string, currentPath: string): boolean {
  if (!targetPath) return false;
  if (targetPath === currentPath) return true;
  if (targetPath !== "/" && currentPath.startsWith(`${targetPath}/`)) {
    return true;
  }
  return false;
}

/** Check if a specific child submenu item is the active child. */
export function isChildActive(child: NavSubItem, item: NavItem, currentPath: string): boolean {
  const normCurrent =
    currentPath.endsWith("/") && currentPath.length > 1 ? currentPath.slice(0, -1) : currentPath;
  const normChild =
    child.path.endsWith("/") && child.path.length > 1 ? child.path.slice(0, -1) : child.path;
  const normParent =
    item.path && item.path.endsWith("/") && item.path.length > 1
      ? item.path.slice(0, -1)
      : item.path;

  // Exact match
  if (normChild === normCurrent) return true;

  // If child path is the same as parent path (e.g. "/dashboard" for "Overview", or "/students" for "All Students"),
  // only highlight it if currentPath is strictly that path (already checked above), NOT for child routes like "/dashboard/activity".
  if (normParent && normChild === normParent) {
    return false;
  }

  // For nested sub-paths (e.g. child is "/students/groups" and currentPath is "/students/groups/details")
  if (normChild !== "/" && normCurrent.startsWith(`${normChild}/`)) {
    return true;
  }

  return false;
}

/** Check if an entire parent NavItem (or any of its children) is active. */
export function isItemActive(item: NavItem, currentPath: string): boolean {
  const normCurrent =
    currentPath.endsWith("/") && currentPath.length > 1 ? currentPath.slice(0, -1) : currentPath;
  if (item.match && (normCurrent === item.match || normCurrent.startsWith(`${item.match}/`)))
    return true;
  const normParent =
    item.path && item.path.endsWith("/") && item.path.length > 1
      ? item.path.slice(0, -1)
      : item.path;

  // If exact match on item.path
  if (normParent && normParent === normCurrent) {
    return true;
  }
  // If any child matches
  if (item.children && item.children.length > 0) {
    return item.children.some((child) => isChildActive(child, item, currentPath));
  }
  if (normParent && normParent !== "/" && normCurrent.startsWith(`${normParent}/`)) {
    return true;
  }
  return false;
}
