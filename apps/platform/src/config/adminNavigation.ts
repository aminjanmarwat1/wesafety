import {
  ArrowLeftRight,
  Award,
  Banknote,
  BarChart3,
  Bell,
  BookOpen,
  Briefcase,
  ChartLine,
  Coins,
  GraduationCap,
  Inbox,
  LayoutDashboard,
  LifeBuoy,
  Megaphone as AnnounceIcon,
  Megaphone,
  Settings,
  Share2,
  ShoppingCart,
  UserRound,
  Users,
  Wallet,
} from "lucide-react";
import type { NavItem, NavSection } from "./navigation";

/**
 * Admin navigation, in two levels:
 *
 *   Sidebar      → one item per module (Students, Orders, …) under collapsible
 *                  section headings, rendered with the Super Admin sidebar pieces.
 *   Module tabs  → the module's own pages, shown as tabs at the top of the page.
 *
 * Deliberately narrower than the Super Admin menu: no users & roles, platform
 * settings or audit logs.
 */

type SearchParams = Record<string, unknown>;

export interface AdminNavChild {
  title: string;
  path: string;
  /** Query params for filtered views, e.g. { status: "pending" } → /admin/orders?status=pending. */
  search?: Record<string, string>;
  /** Extra URLs that count as this page (e.g. a student's profile under "All Students"). */
  alsoActive?: (pathname: string) => boolean;
  /** Hide the tab unless the user has this permission (UI only — the API enforces it). */
  permission?: string;
}

export interface AdminModuleTabs {
  /** Accessible name of the tab bar, e.g. "Students pages". */
  label: string;
  tabs: AdminNavChild[];
}

// ---------------------------------------------------------------------------
// Sidebar
//
// `permission` (Phase 1.3.1) is the permission the module's own API requires, so a role only sees
// the modules it can open — Admin keeps every module with its default permissions; Support, Finance
// and Marketing see their own. An array means "any of these" (the API opens the module for each).
// Items without one are open to every Admin-portal user. UI only: the API enforces all of it.
// ---------------------------------------------------------------------------

export const adminNavSections: NavSection[] = [
  {
    label: "Main",
    // Every Admin-portal role; the API fills only the sections the role's permissions allow.
    items: [{ title: "Dashboard", icon: LayoutDashboard, path: "/admin/dashboard" }],
  },
  {
    label: "Management",
    items: [
      { title: "Students", icon: Users, path: "/admin/students", permission: "students.view" },
      { title: "Courses", icon: BookOpen, path: "/admin/courses", permission: "courses.view" },
      { title: "Orders", icon: ShoppingCart, path: "/admin/orders", permission: "orders.view" },
      {
        title: "Enrollments",
        icon: GraduationCap,
        path: "/admin/enrollments",
        permission: "enrollments.view",
      },
    ],
  },
  {
    label: "Partners",
    items: [
      {
        title: "Affiliates",
        icon: Megaphone,
        path: "/admin/affiliates",
        permission: "affiliates.view",
      },
      { title: "Referrals", icon: Share2, path: "/admin/referrals", permission: "referrals.view" },
      {
        title: "Sales Agents",
        icon: Briefcase,
        path: "/admin/sales-agents",
        permission: "sales_agents.view",
      },
    ],
  },
  {
    label: "Financial",
    items: [
      {
        title: "Commissions",
        icon: Coins,
        path: "/admin/commissions",
        permission: "commissions.view",
      },
      { title: "Wallets", icon: Wallet, path: "/admin/wallets", permission: "wallets.view" },
      { title: "Payouts", icon: Banknote, path: "/admin/payouts", permission: "payouts.view" },
      {
        title: "Transactions",
        icon: ArrowLeftRight,
        path: "/admin/transactions",
        // TransactionService: transactions.view opens every source, each source's view permission opens it.
        permission: [
          "transactions.view",
          "payments.view",
          "commissions.view",
          "payouts.view",
          "wallets.view",
          "loyalty.view",
        ],
      },
    ],
  },
  {
    label: "Loyalty",
    items: [
      // Opens the points overview directly; every /admin/loyalty/… page highlights it.
      {
        title: "Loyalty",
        icon: Award,
        path: "/admin/loyalty/points",
        match: "/admin/loyalty",
        permission: "loyalty.view",
      },
    ],
  },
  {
    label: "Analytics",
    items: [
      // ReportContext: reports.view, or financial_reports.view for the money reports.
      {
        title: "Reports",
        icon: BarChart3,
        path: "/admin/reports",
        permission: ["reports.view", "financial_reports.view"],
      },
      { title: "Analytics", icon: ChartLine, path: "/admin/analytics", permission: "reports.view" },
    ],
  },
  {
    label: "Communication",
    items: [
      { title: "Notifications", icon: Bell, path: "/admin/notifications" },
      {
        title: "Announcements",
        icon: AnnounceIcon,
        path: "/admin/announcements",
        // The Admin page lists announcements in manage mode (announcements.view).
        permission: "announcements.view",
      },
      {
        title: "Support Requests",
        icon: Inbox,
        path: "/admin/support",
        permission: "support.view",
      },
    ],
  },
  {
    label: "System",
    items: [
      { title: "Profile", icon: UserRound, path: "/admin/profile" },
      { title: "Settings", icon: Settings, path: "/admin/settings" },
    ],
  },
];

/** Pinned above the account card at the bottom of the sidebar. */
export const adminHelpItem: NavItem = {
  title: "Help & Support",
  icon: LifeBuoy,
  path: "/admin/help",
};

// ---------------------------------------------------------------------------
// Module tabs (page-level navigation)
//
// Modules whose pages already carry their own navigation keep it and aren't
// listed: Dashboard (Overview / Activity / Quick Actions), Wallets and
// Transactions (view tabs), Reports (report types), Analytics (sections),
// Notifications (category tabs), Settings (section menu) and Help (sections).
// ---------------------------------------------------------------------------

const STUDENT_SUBPAGES = new Set(["add", "groups", "import"]);
const COURSE_SUBPAGES = new Set(["add", "categories", "instructors"]);
const AFFILIATE_SUBPAGES = new Set(["add", "performance", "commission-rules", "materials"]);
const REFERRAL_SUBPAGES = new Set(["rewards"]);
const SALES_AGENT_SUBPAGES = new Set(["add", "performance", "commission"]);
const COMMISSION_SUBPAGES = new Set(["rules"]);
const PAYOUT_SUBPAGES = new Set(["settings"]);

/** True for /admin/<section>/<record-id>[/...] — e.g. a profile or its edit page. */
function isRecordPage(pathname: string, section: string, subpages: Set<string>) {
  const [, , current, segment] = pathname.split("/");
  return current === section && Boolean(segment) && !subpages.has(segment ?? "");
}

export const adminModuleTabs: AdminModuleTabs[] = [
  {
    label: "Students pages",
    tabs: [
      {
        title: "All Students",
        path: "/admin/students",
        alsoActive: (p) => isRecordPage(p, "students", STUDENT_SUBPAGES),
      },
      { title: "Add Student", path: "/admin/students/add", permission: "students.create" },
      { title: "Student Groups", path: "/admin/students/groups" },
      { title: "Import Students", path: "/admin/students/import", permission: "students.import" },
    ],
  },
  {
    label: "Courses pages",
    tabs: [
      {
        title: "All Courses",
        path: "/admin/courses",
        alsoActive: (p) => isRecordPage(p, "courses", COURSE_SUBPAGES),
      },
      { title: "Add Course", path: "/admin/courses/add", permission: "courses.create" },
      { title: "Categories", path: "/admin/courses/categories" },
      { title: "Instructors", path: "/admin/courses/instructors" },
    ],
  },
  {
    label: "Orders pages",
    tabs: [
      {
        title: "All Orders",
        path: "/admin/orders",
        alsoActive: (p) => isRecordPage(p, "orders", new Set()),
      },
      { title: "Pending", path: "/admin/orders", search: { status: "pending" } },
      { title: "Completed", path: "/admin/orders", search: { status: "completed" } },
      { title: "Refunded", path: "/admin/orders", search: { status: "refunded" } },
      { title: "Cancelled", path: "/admin/orders", search: { status: "cancelled" } },
    ],
  },
  {
    label: "Enrollments pages",
    tabs: [
      {
        title: "All Enrollments",
        path: "/admin/enrollments",
        alsoActive: (p) => isRecordPage(p, "enrollments", new Set()),
      },
      { title: "Active", path: "/admin/enrollments", search: { status: "active" } },
      { title: "Completed", path: "/admin/enrollments", search: { status: "completed" } },
      { title: "Cancelled", path: "/admin/enrollments", search: { status: "cancelled" } },
    ],
  },
  {
    label: "Affiliates pages",
    tabs: [
      {
        title: "All Affiliates",
        path: "/admin/affiliates",
        alsoActive: (p) => isRecordPage(p, "affiliates", AFFILIATE_SUBPAGES),
      },
      { title: "Add Affiliate", path: "/admin/affiliates/add" },
      { title: "Performance", path: "/admin/affiliates/performance" },
      { title: "Commission Rules", path: "/admin/affiliates/commission-rules" },
      { title: "Marketing Materials", path: "/admin/affiliates/materials" },
    ],
  },
  {
    label: "Referrals pages",
    tabs: [
      {
        title: "All Referrals",
        path: "/admin/referrals",
        alsoActive: (p) => isRecordPage(p, "referrals", REFERRAL_SUBPAGES),
      },
      { title: "Pending", path: "/admin/referrals", search: { status: "pending" } },
      { title: "Converted", path: "/admin/referrals", search: { status: "converted" } },
      { title: "Referral Rewards", path: "/admin/referrals/rewards" },
    ],
  },
  {
    label: "Sales agents pages",
    tabs: [
      {
        title: "All Sales Agents",
        path: "/admin/sales-agents",
        alsoActive: (p) => isRecordPage(p, "sales-agents", SALES_AGENT_SUBPAGES),
      },
      { title: "Add Sales Agent", path: "/admin/sales-agents/add" },
      { title: "Performance", path: "/admin/sales-agents/performance" },
      { title: "Commission", path: "/admin/sales-agents/commission" },
    ],
  },
  {
    label: "Commissions pages",
    tabs: [
      {
        title: "Overview",
        path: "/admin/commissions",
        alsoActive: (p) => isRecordPage(p, "commissions", COMMISSION_SUBPAGES),
      },
      { title: "Pending", path: "/admin/commissions", search: { status: "pending" } },
      { title: "Available", path: "/admin/commissions", search: { status: "available" } },
      { title: "Paid", path: "/admin/commissions", search: { status: "paid" } },
      { title: "Rules", path: "/admin/commissions/rules" },
    ],
  },
  {
    // The payouts list has its own status tabs (Pending, Approved, …).
    label: "Payouts pages",
    tabs: [
      {
        title: "All Payouts",
        path: "/admin/payouts",
        alsoActive: (p) => isRecordPage(p, "payouts", PAYOUT_SUBPAGES),
      },
      { title: "Payout Settings", path: "/admin/payouts/settings" },
    ],
  },
  {
    // Rewards and Redemptions have their own status tabs.
    label: "Loyalty pages",
    tabs: [
      { title: "Overview", path: "/admin/loyalty/points" },
      { title: "Points Activity", path: "/admin/loyalty/points/activity" },
      { title: "Earning Rules", path: "/admin/loyalty/points/rules" },
      {
        title: "Rewards",
        path: "/admin/loyalty/rewards",
        alsoActive: (p) => {
          const [, , , section, id] = p.split("/");
          return section === "rewards" && Boolean(id) && id !== "new" && id !== "rules";
        },
      },
      { title: "Create Reward", path: "/admin/loyalty/rewards/new" },
      { title: "Reward Rules", path: "/admin/loyalty/rewards/rules" },
      { title: "Redemptions", path: "/admin/loyalty/redemptions" },
    ],
  },
  {
    // The announcements list has its own status tabs (Scheduled, Published, …).
    label: "Announcements pages",
    tabs: [
      {
        title: "All Announcements",
        path: "/admin/announcements",
        alsoActive: (p) => isRecordPage(p, "announcements", new Set(["create"])),
      },
      { title: "Create Announcement", path: "/admin/announcements/create" },
    ],
  },
];

/**
 * A tab is active when its path matches and its query params match. A tab
 * without `search` (e.g. "All Orders") only matches when no sibling's filter is applied.
 */
export function isChildActive(
  child: AdminNavChild,
  pathname: string,
  search: SearchParams = {},
  siblings: AdminNavChild[] = [],
) {
  const path = pathname.replace(/\/$/, "");
  if (child.alsoActive?.(path)) return true;
  if (path !== child.path) return false;
  if (child.search) {
    return Object.entries(child.search).every(([key, value]) => search[key] === value);
  }
  const filteredSibling = siblings.some(
    (sibling) =>
      sibling !== child &&
      sibling.path === child.path &&
      sibling.search &&
      Object.entries(sibling.search).every(([key, value]) => search[key] === value),
  );
  return !filteredSibling;
}

/**
 * The module whose tabs belong on this page. Only a module's own pages show the
 * tabs — record pages (a student's profile, an order) have their own header and
 * back link instead.
 */
export function moduleTabsFor(pathname: string) {
  const path = pathname.replace(/\/$/, "");
  return adminModuleTabs.find((m) => m.tabs.some((t) => t.path === path)) ?? null;
}

// ---------------------------------------------------------------------------
// Permission-based visibility and page access (Phase 1.3.1). UI only: the API
// checks the same permissions on every request, so these never protect data.
// ---------------------------------------------------------------------------

type Can = (permission: string) => boolean;

/** The "any of" list for a permission field (empty = no permission needed). */
function anyOf(permission: string | readonly string[] | undefined): readonly string[] {
  if (!permission) return [];
  return typeof permission === "string" ? [permission] : permission;
}

/** True when `can` grants the item's permission (or any of them); items without one are open. */
export function canOpenAdminItem(
  item: { permission?: string | readonly string[] | undefined },
  can: Can,
): boolean {
  const needed = anyOf(item.permission);
  return needed.length === 0 || needed.some((p) => can(p));
}

/** The sidebar as this user may see it: hidden modules removed, empty sections dropped. */
export function visibleAdminNavSections(can: Can): NavSection[] {
  return adminNavSections
    .map((section) => ({
      ...section,
      items: section.items.filter((i) => canOpenAdminItem(i, can)),
    }))
    .filter((section) => section.items.length > 0);
}

/** The sidebar module that owns a page (its path, or its `match` prefix). */
export function adminModuleFor(pathname: string): NavItem | null {
  const path = pathname.replace(/\/$/, "");
  for (const section of adminNavSections) {
    for (const item of section.items) {
      const base = item.match ?? item.path;
      if (base && (path === base || path.startsWith(`${base}/`))) return item;
    }
  }
  return null;
}

/**
 * What a /admin page needs: its module's permission and, for a page that is itself gated
 * (e.g. /admin/students/add → students.create), that page's permission too. Each entry is
 * an "any of" list; all entries must be met.
 */
export function adminPageRequirements(pathname: string): Array<readonly string[]> {
  const path = pathname.replace(/\/$/, "");
  const requirements: Array<readonly string[]> = [];
  const module = adminModuleFor(path);
  if (module) {
    const needed = anyOf(module.permission);
    if (needed.length) requirements.push(needed);
  }
  for (const group of adminModuleTabs) {
    for (const tab of group.tabs) {
      if (tab.path === path && tab.permission) requirements.push([tab.permission]);
    }
  }
  return requirements;
}

/** Whether this user may open a /admin page (UI routing only). */
export function canOpenAdminPath(pathname: string, can: Can): boolean {
  return adminPageRequirements(pathname).every((needed) => needed.some((p) => can(p)));
}
