import type { LucideIcon } from "lucide-react";
import {
  BookPlus,
  Briefcase,
  ClipboardPlus,
  HeartHandshake,
  Inbox,
  Link2,
  ShoppingCart,
  UserPlus,
} from "lucide-react";

export type QuickActionCategory = "Management" | "Partners" | "Operations";

export const CATEGORIES: { id: QuickActionCategory; description: string }[] = [
  { id: "Management", description: "Students, courses, orders and enrollments" },
  { id: "Partners", description: "Affiliates, sales agents and referrals" },
  { id: "Operations", description: "Support for learners and partners" },
];

/** Every quick action opens the real page or workflow for the task. */
export interface AdminQuickAction {
  id: string;
  title: string;
  description: string;
  category: QuickActionCategory;
  icon: LucideIcon;
  keywords: string[];
  to:
    | "/admin/students/add"
    | "/admin/courses/add"
    | "/admin/orders"
    | "/admin/enrollments"
    | "/admin/affiliates/add"
    | "/admin/sales-agents/add"
    | "/admin/referrals"
    | "/admin/support";
  /** Opens the page's create workflow (`?create=true`). */
  create?: boolean;
}

export const ADMIN_QUICK_ACTIONS: AdminQuickAction[] = [
  {
    id: "add-student",
    title: "Add Student",
    description: "Register a new learner with contact details, group and courses.",
    category: "Management",
    icon: UserPlus,
    keywords: ["student", "learner", "register", "new"],
    to: "/admin/students/add",
  },
  {
    id: "add-course",
    title: "Add Course",
    description: "Draft a new course with pricing, duration and delivery mode.",
    category: "Management",
    icon: BookPlus,
    keywords: ["course", "catalog", "program", "syllabus"],
    to: "/admin/courses/add",
  },
  {
    id: "create-order",
    title: "Create Order",
    description: "Record a course purchase for a student, e.g. a bank transfer.",
    category: "Management",
    icon: ShoppingCart,
    keywords: ["order", "purchase", "payment", "invoice", "sale"],
    to: "/admin/orders",
    create: true,
  },
  {
    id: "create-enrollment",
    title: "Create Enrollment",
    description: "Place a student on a course intake and set their start date.",
    category: "Management",
    icon: ClipboardPlus,
    keywords: ["enrollment", "enrol", "intake", "cohort", "class"],
    to: "/admin/enrollments",
    create: true,
  },
  {
    id: "add-affiliate",
    title: "Add Affiliate",
    description: "Invite a partner to refer students and earn on conversions.",
    category: "Partners",
    icon: HeartHandshake,
    keywords: ["affiliate", "partner", "invite", "referral code"],
    to: "/admin/affiliates/add",
  },
  {
    id: "add-sales-agent",
    title: "Add Sales Agent",
    description: "Onboard a sales agent with a region, monthly target and commission rate.",
    category: "Partners",
    icon: Briefcase,
    keywords: ["sales", "agent", "rep", "corporate", "target"],
    to: "/admin/sales-agents/add",
  },
  {
    id: "review-referrals",
    title: "Review Referrals",
    description: "Check referral attribution and reject invalid referrals.",
    category: "Partners",
    icon: Link2,
    keywords: ["referral", "attribution", "refer", "affiliate", "review"],
    to: "/admin/referrals",
  },
  {
    id: "support-requests",
    title: "Support Requests",
    description: "Answer support requests from learners, affiliates and sales agents.",
    category: "Operations",
    icon: Inbox,
    keywords: ["support", "help", "request", "ticket", "reply"],
    to: "/admin/support",
  },
];

export const QUICK_ACTIONS_BY_ID = new Map(
  ADMIN_QUICK_ACTIONS.map((action) => [action.id, action]),
);

export function matchesSearch(action: AdminQuickAction, term: string) {
  const query = term.trim().toLowerCase();
  if (!query) return true;
  return [action.title, action.description, action.category, ...action.keywords].some((field) =>
    field.toLowerCase().includes(query),
  );
}
