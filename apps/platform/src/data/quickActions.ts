export type QuickActionCategory =
  "Management" | "Partners" | "Financial" | "Loyalty" | "Communication";

export interface QuickActionItem {
  id: string;
  title: string;
  description: string;
  category: QuickActionCategory;
  iconName: string;
  route: string;
  favorite: boolean;
  tags: string[];
  allowedRoles: string[];
  lastUsed?: string | null;
}

export interface QuickActionActivityLog {
  id: string;
  actionTitle: string;
  targetName: string;
  timestamp: string;
  type: string;
  status: "success" | "pending" | "approved";
}

export const INITIAL_QUICK_ACTIONS: QuickActionItem[] = [
  // ==========================================
  // MANAGEMENT
  // ==========================================
  {
    id: "add-student",
    title: "Add Student",
    description: "Create a new student profile.",
    category: "Management",
    iconName: "GraduationCap",
    route: "/students",
    favorite: true,
    tags: ["student", "user", "create", "onboard", "profile", "add student"],
    allowedRoles: ["Super Admin", "Admin"],
    lastUsed: null,
  },
  {
    id: "add-course",
    title: "Add Course",
    description: "Create and publish a new course.",
    category: "Management",
    iconName: "BookOpen",
    route: "/courses",
    favorite: false,
    tags: ["course", "curriculum", "publish", "education", "content"],
    allowedRoles: ["Super Admin", "Admin"],
    lastUsed: null,
  },
  {
    id: "create-order",
    title: "Create Order",
    description: "Create a new course order.",
    category: "Management",
    iconName: "ShoppingCart",
    route: "/orders",
    favorite: false,
    tags: ["order", "purchase", "payment", "sale", "checkout", "transaction", "invoice"],
    allowedRoles: ["Super Admin", "Admin", "Sales Agent"],
    lastUsed: null,
  },
  {
    id: "create-enrollment",
    title: "Create Enrollment",
    description: "Enroll a student into a course.",
    category: "Management",
    iconName: "ClipboardList",
    route: "/enrollments",
    favorite: false,
    tags: ["enrollment", "student", "register", "course", "access", "enroll"],
    allowedRoles: ["Super Admin", "Admin"],
    lastUsed: null,
  },

  // ==========================================
  // PARTNERS
  // ==========================================
  {
    id: "create-affiliate",
    title: "Create Affiliate",
    description: "Register a new affiliate partner.",
    category: "Partners",
    iconName: "Users",
    route: "/affiliates",
    favorite: true,
    tags: ["affiliate", "partner", "referral", "agency", "creator"],
    allowedRoles: ["Super Admin", "Admin"],
    lastUsed: null,
  },
  {
    id: "add-sales-agent",
    title: "Add Sales Agent",
    description: "Create a new sales agent.",
    category: "Partners",
    iconName: "UserCheck",
    route: "/sales-agents",
    favorite: false,
    tags: ["sales", "agent", "team", "rep", "partner", "sales agent"],
    allowedRoles: ["Super Admin", "Admin"],
    lastUsed: null,
  },
  {
    id: "review-referrals",
    title: "Review Referrals",
    description: "Check referral attribution and reject invalid referrals.",
    category: "Partners",
    iconName: "Link2",
    route: "/referrals",
    favorite: false,
    tags: ["referral", "attribution", "link", "partner", "commission"],
    allowedRoles: ["Super Admin", "Admin"],
    lastUsed: null,
  },

  // ==========================================
  // FINANCIAL
  // ==========================================
  {
    id: "approve-commission",
    title: "Approve Commission",
    description: "Review and approve pending commissions.",
    category: "Financial",
    iconName: "Coins",
    route: "/commissions",
    favorite: true,
    tags: ["commission", "approve", "financial", "payment", "earnings", "payout", "partner"],
    allowedRoles: ["Super Admin", "Admin"],
    lastUsed: null,
  },
  {
    id: "process-payout",
    title: "Process Payout",
    description: "Review and process payout requests.",
    category: "Financial",
    iconName: "ArrowUpRight",
    route: "/payouts",
    favorite: true,
    tags: ["payout", "withdraw", "bank", "financial", "payment", "transfer", "disbursement"],
    allowedRoles: ["Super Admin", "Admin"],
    lastUsed: null,
  },

  // ==========================================
  // LOYALTY
  // ==========================================
  {
    id: "add-loyalty-reward",
    title: "Add Loyalty Reward",
    description: "Create a new loyalty reward.",
    category: "Loyalty",
    iconName: "Sparkles",
    route: "/loyalty/rewards",
    favorite: false,
    tags: ["loyalty", "reward", "points", "perk", "voucher", "bonus"],
    allowedRoles: ["Super Admin", "Admin"],
    lastUsed: null,
  },

  // ==========================================
  // COMMUNICATION
  // ==========================================
];

/** Actions completed in this session appear here (nothing is pre-filled). */
export const INITIAL_RECENT_ACTIVITY: QuickActionActivityLog[] = [];
