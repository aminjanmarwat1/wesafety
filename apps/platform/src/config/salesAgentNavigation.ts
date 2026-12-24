import {
  ArrowLeftRight,
  Banknote,
  Bell,
  ChartLine,
  GraduationCap,
  LayoutDashboard,
  LifeBuoy,
  Send,
  Settings,
  ShoppingCart,
  Target,
  UserPlus,
  UserRound,
  Users,
  Wallet,
} from "lucide-react";
import type { NavItem, NavSection } from "./navigation";

/**
 * Sales Agent sidebar — main modules only, grouped like the Admin and Affiliate portals.
 * Each module opens its own page; views within a module (Pipeline/List, status, courses…)
 * are page-level tabs, never nested sidebar items.
 *
 * `permission` (Stage 1.3.4) is the permission the module's own API requires (routes/api.php,
 * /api/sales/*), so the menu and the page guard follow the role's permissions as the Super Admin
 * sets them. UI only — the API refuses the same requests with 403.
 */
export const salesAgentNavSections: NavSection[] = [
  {
    label: "Main",
    items: [
      {
        title: "Dashboard",
        icon: LayoutDashboard,
        path: "/sales-agent/dashboard",
        permission: "leads.view",
      },
    ],
  },
  {
    label: "Sales",
    items: [
      { title: "Leads", icon: UserPlus, path: "/sales-agent/leads", permission: "leads.view" },
      {
        title: "Customers",
        icon: Users,
        path: "/sales-agent/customers",
        permission: "customers.view",
      },
      {
        title: "Orders",
        icon: ShoppingCart,
        path: "/sales-agent/orders",
        permission: "orders.view",
      },
      {
        title: "Enrollments",
        icon: GraduationCap,
        path: "/sales-agent/enrollments",
        permission: "enrollments.view",
      },
    ],
  },
  {
    label: "Performance",
    items: [
      {
        title: "Performance",
        icon: ChartLine,
        path: "/sales-agent/performance",
        permission: "performance.view",
      },
      {
        title: "Targets",
        icon: Target,
        path: "/sales-agent/targets",
        permission: "performance.view",
      },
      {
        title: "Commissions",
        icon: Banknote,
        path: "/sales-agent/commissions",
        permission: "commissions.view",
      },
    ],
  },
  {
    label: "Financial",
    items: [
      {
        title: "Wallet",
        icon: Wallet,
        path: "/sales-agent/wallet",
        permission: "commissions.view",
      },
      {
        title: "Payouts",
        icon: Send,
        path: "/sales-agent/payouts",
        permission: "commissions.view",
      },
      {
        title: "Transactions",
        icon: ArrowLeftRight,
        path: "/sales-agent/transactions",
        permission: "commissions.view",
      },
    ],
  },
  {
    label: "Communication",
    items: [
      { title: "Notifications", icon: Bell, path: "/sales-agent/notifications" },
      { title: "Announcements", icon: Bell, path: "/sales-agent/announcements" },
    ],
  },
  {
    label: "Account",
    items: [
      { title: "Profile", icon: UserRound, path: "/sales-agent/profile" },
      { title: "Settings", icon: Settings, path: "/sales-agent/settings" },
    ],
  },
];

/** The Help section — pinned above the account card, as in the Affiliate sidebar. */
export const salesAgentHelpItem: NavItem = {
  title: "Help & Support",
  icon: LifeBuoy,
  path: "/sales-agent/help",
};
