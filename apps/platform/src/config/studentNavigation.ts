import {
  Award,
  Bell,
  BookOpen,
  CreditCard,
  Gift,
  LayoutDashboard,
  LifeBuoy,
  ListChecks,
  ReceiptText,
  Settings,
  Star,
  UserRound,
} from "lucide-react";
import type { NavItem, NavSection } from "./navigation";

/**
 * Learner sidebar — main modules only. Views inside a module (status tabs, sections) live
 * on the page itself, never as nested sidebar items. Help & Support is pinned to the footer.
 */
export const studentNavSections: NavSection[] = [
  {
    label: "Main",
    items: [{ title: "Dashboard", icon: LayoutDashboard, path: "/student/dashboard" }],
  },
  {
    label: "Learning",
    items: [
      { title: "My Courses", icon: BookOpen, path: "/student/courses" },
      { title: "Enrollments", icon: ListChecks, path: "/student/enrollments" },
      { title: "Certificates", icon: Award, path: "/student/certificates" },
    ],
  },
  {
    label: "Financial",
    items: [
      { title: "Orders", icon: ReceiptText, path: "/student/orders" },
      { title: "Payments", icon: CreditCard, path: "/student/payments" },
    ],
  },
  {
    label: "Engagement",
    items: [
      { title: "Referrals", icon: Gift, path: "/student/referrals" },
      { title: "Loyalty & Rewards", icon: Star, path: "/student/loyalty" },
    ],
  },
  {
    label: "Communication",
    items: [
      { title: "Notifications", icon: Bell, path: "/student/notifications" },
      { title: "Announcements", icon: Bell, path: "/student/announcements" },
    ],
  },
  {
    label: "Account",
    items: [
      { title: "Profile", icon: UserRound, path: "/student/profile" },
      { title: "Settings", icon: Settings, path: "/student/settings" },
    ],
  },
];

export const studentHelpItem: NavItem = {
  title: "Help & Support",
  icon: LifeBuoy,
  path: "/student/help",
};
