import {
  ArrowLeftRight,
  Banknote,
  Bell,
  ChartLine,
  Coins,
  LayoutDashboard,
  LifeBuoy,
  Link2,
  Megaphone,
  Settings,
  UserPlus,
  UserRound,
  Wallet,
} from "lucide-react";
import type { NavItem } from "./navigation";

export interface AffiliateNavSection {
  label: string;
  items: NavItem[];
}

/**
 * Affiliate portal sidebar — main modules only, grouped under collapsible section
 * headings exactly like the Super Admin and Admin sidebars. No subpages: a module's
 * secondary navigation (status tabs, sections) lives inside its page. The affiliate only ever sees their own
 * data; there are no Admin or Super Admin entries here.
 */
export const affiliateNavSections: AffiliateNavSection[] = [
  {
    label: "Main",
    items: [{ title: "Dashboard", icon: LayoutDashboard, path: "/affiliate/dashboard" }],
  },
  {
    label: "Marketing",
    items: [
      { title: "Referral Links", icon: Link2, path: "/affiliate/referral-links" },
      { title: "Campaigns", icon: Megaphone, path: "/affiliate/campaigns" },
      { title: "Marketing Materials", icon: Megaphone, path: "/affiliate/materials" },
      { title: "Referrals", icon: UserPlus, path: "/affiliate/referrals" },
    ],
  },
  {
    label: "Performance",
    items: [
      { title: "Performance", icon: ChartLine, path: "/affiliate/performance" },
      { title: "Commissions", icon: Coins, path: "/affiliate/commissions" },
    ],
  },
  {
    label: "Financial",
    items: [
      { title: "Wallet", icon: Wallet, path: "/affiliate/wallet" },
      { title: "Payouts", icon: Banknote, path: "/affiliate/payouts" },
      { title: "Transactions", icon: ArrowLeftRight, path: "/affiliate/transactions" },
    ],
  },
  {
    label: "Communication",
    items: [
      { title: "Notifications", icon: Bell, path: "/affiliate/notifications" },
      { title: "Announcements", icon: Megaphone, path: "/affiliate/announcements" },
    ],
  },
  {
    label: "Account",
    items: [
      { title: "Profile", icon: UserRound, path: "/affiliate/profile" },
      { title: "Settings", icon: Settings, path: "/affiliate/settings" },
    ],
  },
];

/** Pinned at the bottom of the sidebar, above the account card (like Super Admin / Admin). */
export const affiliateHelpItem: NavItem = {
  title: "Help & Support",
  icon: LifeBuoy,
  path: "/affiliate/help",
};

/** Every module in sidebar order (used for the header breadcrumb and search). */
export const affiliateNavItems: NavItem[] = [
  ...affiliateNavSections.flatMap((s) => s.items),
  affiliateHelpItem,
];
