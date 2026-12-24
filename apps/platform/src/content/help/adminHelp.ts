/**
 * Admin Help content: static guides and FAQs about the Admin panel. Figures (limits, days) come
 * from the server's real settings (`HelpFacts` from /api/help), so the text never drifts from
 * what the panel enforces. No view counts, ratings or "updated" dates — nothing invented.
 */
import type { HelpFacts } from "@/api/help";

export type HelpCategory =
  | "getting-started"
  | "students"
  | "orders"
  | "partners"
  | "commissions"
  | "wallets"
  | "loyalty"
  | "reports"
  | "account";

export type HelpBlock =
  | { type: "p"; text: string }
  | { type: "h"; text: string }
  | { type: "steps"; items: string[] }
  | { type: "list"; items: string[] }
  | { type: "tip"; text: string };

export interface HelpArticle {
  id: string;
  slug: string;
  title: string;
  category: HelpCategory;
  summary: string;
  keywords: string[];
  blocks: HelpBlock[];
  /** Where in the panel this is done. */
  link: { label: string; to: string; search?: Record<string, string> } | null;
}

export interface HelpArticleSummary {
  id: string;
  slug: string;
  title: string;
  category: HelpCategory;
  summary: string;
  readMins: number;
}

export interface HelpFaq {
  id: string;
  category: HelpCategory;
  question: string;
  answer: string;
  /** Article that explains it in more detail. */
  articleSlug: string | null;
}

export interface HelpSearchResult {
  articles: HelpArticleSummary[];
  faqs: HelpFaq[];
}

export const HELP_CATEGORIES: { key: HelpCategory; label: string; description: string }[] = [
  {
    key: "getting-started",
    label: "Getting started",
    description: "Find your way around and learn what Admins can do.",
  },
  {
    key: "students",
    label: "Students & courses",
    description: "Add and import students, manage enrollments.",
  },
  { key: "orders", label: "Orders & refunds", description: "Payments, refunds and cancellations." },
  {
    key: "partners",
    label: "Affiliates & referrals",
    description: "Applications, referrals and referral rewards.",
  },
  {
    key: "commissions",
    label: "Commissions & payouts",
    description: "Commission rules and the payout process.",
  },
  {
    key: "wallets",
    label: "Wallets & transactions",
    description: "Balances and the transaction ledger.",
  },
  {
    key: "loyalty",
    label: "Loyalty & rewards",
    description: "Points, rewards and redemption requests.",
  },
  {
    key: "reports",
    label: "Reports & communication",
    description: "Exports, analytics and announcements.",
  },
  {
    key: "account",
    label: "Account & security",
    description: "Your profile, password, sessions and notifications.",
  },
];

/** Guides shown first on the Help Center (chosen for common tasks — not by popularity). */
export const START_HERE = [
  "admin-panel-tour",
  "admin-permissions",
  "refund-an-order",
  "manage-enrollments",
  "referral-rewards",
  "support-requests",
];

export const POPULAR_SEARCHES = ["refund", "payout", "commission rule", "enrollment", "export"];

const pkr = (n: number | undefined) =>
  n === undefined ? "the configured amount" : `PKR ${n.toLocaleString("en-US")}`;
const num = (n: number | undefined) =>
  n === undefined ? "the configured" : n.toLocaleString("en-US");
const pct = (n: number | undefined) => (n === undefined ? "the configured rate" : `${n}%`);
const days = (n: number | undefined) => (n === undefined ? "the configured number of" : String(n));

export function buildAdminHelp(f: HelpFacts): { articles: HelpArticle[]; faqs: HelpFaq[] } {
  const articles: Omit<HelpArticle, "id">[] = [
    {
      slug: "admin-panel-tour",
      title: "A tour of the Admin panel",
      category: "getting-started",
      summary: "Where everything lives: the sidebar, notifications, your profile and settings.",
      keywords: ["navigation", "sidebar", "menu", "overview", "start"],
      link: { label: "Go to the dashboard", to: "/admin/dashboard" },
      blocks: [
        {
          type: "p",
          text: "The Admin panel is split into sections in the sidebar: Management, Partners, Financial, Loyalty, Analytics, Communication and System, with Dashboard at the top and Help & Support pinned at the bottom. Click a section heading to show its modules. A module's pages are tabs at the top of the page — for example Orders → Pending, or Students → Import Students.",
        },
        { type: "h", text: "The header" },
        {
          type: "list",
          items: [
            "The breadcrumb shows where you are — click an earlier part to go back.",
            "The bell shows your latest notifications and how many are unread.",
            "Your avatar opens your profile, settings and sign-out.",
          ],
        },
        { type: "h", text: "Make it yours" },
        {
          type: "p",
          text: "In Settings you can choose the page you land on after signing in, switch the theme and pick which notifications reach you.",
        },
      ],
    },
    {
      slug: "admin-permissions",
      title: "What Admins can and can't do",
      category: "getting-started",
      summary: "Your role's permissions, your limits, and what only a Super Admin can do.",
      keywords: ["limits", "permissions", "super admin", "role", "approval", "access"],
      link: { label: "See your role on your profile", to: "/admin/profile" },
      blocks: [
        {
          type: "p",
          text: "What you can do depends on the permissions of your role, set by a Super Admin in Users & Roles. Pages and buttons you don't have permission for are hidden or refused.",
        },
        { type: "h", text: "Limits that apply to Admins" },
        {
          type: "list",
          items: [
            `Refunds up to ${pkr(f.refundLimit)} per refund — larger refunds can only be made by a Super Admin.`,
            `Commission rates up to ${pct(f.maxCommissionRate)} for an affiliate and ${pct(f.maxAgentRate)} for a sales agent, and flat commission rules up to ${pkr(f.maxFixedCommission)}.`,
            `Loyalty adjustments up to ${num(f.loyaltyAdjustLimit)} points at a time and rewards priced up to ${num(f.loyaltyRewardLimit)} points — if your role includes loyalty adjustments or rewards.`,
          ],
        },
        { type: "h", text: "Super Admin only (unless granted to your role)" },
        {
          type: "p",
          text: "Users, roles and permissions, platform settings, the LMS connection, manual wallet adjustments, creating commission rules, and approving or sending payouts.",
        },
        {
          type: "tip",
          text: "Need something above your limit or a permission you don't have? Send a support request with the category “Access & permissions” — Admin requests go to a Super Admin.",
        },
      ],
    },
    {
      slug: "add-import-students",
      title: "Adding and importing students",
      category: "students",
      summary: "Add one student with the form, or many at once from a CSV file.",
      keywords: ["student", "import", "csv", "add", "bulk", "upload"],
      link: { label: "Open Import Students", to: "/admin/students/import" },
      blocks: [
        { type: "h", text: "Add a single student" },
        {
          type: "steps",
          items: [
            "Go to Students → Add Student.",
            "Fill in their name, email and phone. The email must not already be in use.",
            "Optionally enroll them in a course and add them to a group.",
            "Save the student.",
          ],
        },
        { type: "h", text: "Import from a file" },
        {
          type: "steps",
          items: [
            "Go to Students → Import Students and download the template.",
            "Fill in one student per row and save it as CSV.",
            "Upload the file. Rows with problems are listed so you can fix them before importing.",
            "Confirm the import.",
          ],
        },
        {
          type: "tip",
          text: "Rows whose email already belongs to a student are skipped rather than overwritten.",
        },
      ],
    },
    {
      slug: "manage-enrollments",
      title: "Managing enrollments",
      category: "students",
      summary: "Pending, active, completed and cancelled enrollments, and online learning access.",
      keywords: ["enrollment", "course", "cancel", "complete", "lms", "pending"],
      link: { label: "Open Enrollments", to: "/admin/enrollments" },
      blocks: [
        {
          type: "p",
          text: "An enrollment connects a student to a course. It's Pending until the order is paid, then Active. Staff mark it Completed when the student finishes, or Cancelled if it's stopped.",
        },
        {
          type: "list",
          items: [
            "Open an enrollment to see the student, the order, its history and — when the LMS integration is on — whether the student's online learning access is set up.",
            "Course content and learning progress live in the external LMS; the learner opens it with Start Course.",
            "Cancelling an enrollment doesn't refund the order — refund it from the order page.",
          ],
        },
      ],
    },
    {
      slug: "refund-an-order",
      title: "Refunding an order",
      category: "orders",
      summary: `Full and partial refunds, and what happens above ${pkr(f.refundLimit)}.`,
      keywords: ["refund", "order", "partial", "money back", "cancel", "payment"],
      link: { label: "Open Orders", to: "/admin/orders" },
      blocks: [
        {
          type: "steps",
          items: [
            "Open the order from Orders.",
            "Select Refund and enter a full or partial amount.",
            "Add a reason for the record.",
            "Confirm. The refund appears in Transactions and the learner is notified in their portal.",
          ],
        },
        {
          type: "p",
          text: `You can refund up to ${pkr(f.refundLimit)} at a time. Larger refunds are refused for Admins — ask a Super Admin to make them (send a support request with the order number).`,
        },
        {
          type: "tip",
          text: "Refunds reduce the commission earned on the order in proportion; a full refund reverses it.",
        },
      ],
    },
    {
      slug: "affiliate-applications",
      title: "Reviewing affiliate applications",
      category: "partners",
      summary: "Approve or reject new affiliates, and what they get once approved.",
      keywords: ["affiliate", "application", "approve", "reject", "partner"],
      link: { label: "Open Affiliates", to: "/admin/affiliates" },
      blocks: [
        {
          type: "steps",
          items: [
            "Open Affiliates and filter by Pending.",
            "Open an application to see their details and pitch.",
            "Approve to activate them, or Reject with a reason.",
          ],
        },
        {
          type: "p",
          text: "Approved affiliates can sign in, get a default referral link and earn commission on paid orders from the learners they refer.",
        },
      ],
    },
    {
      slug: "referral-rewards",
      title: "How referrals are tracked and rewarded",
      category: "partners",
      summary:
        "From the first click to the affiliate's commission — and how self-referrals are caught.",
      keywords: ["referral", "reward", "commission", "convert", "self-referral", "attribution"],
      link: { label: "Open Referrals", to: "/admin/referrals" },
      blocks: [
        {
          type: "p",
          text: `A referral is recorded when someone opens an affiliate's link or uses their code. It's linked to the learner if they sign up within ${days(f.attributionDays)} days, and their orders count for the affiliate for ${days(f.attributionDays)} days after sign-up. It's Converted once the learner pays.`,
        },
        {
          type: "p",
          text: "Paid orders from referred learners earn the affiliate a commission — see Referrals → Referral Rewards. Learners don't have referral codes and earn no points for referrals.",
        },
        {
          type: "tip",
          text: "Self-referrals — where the learner's email or phone matches the affiliate's — are rejected automatically. You can reject any other invalid referral from its page.",
        },
      ],
    },
    {
      slug: "commission-rules",
      title: "How commission rules work",
      category: "commissions",
      summary: "Which rate applies to a sale, and who can create rules.",
      keywords: ["commission", "rule", "rate", "percentage", "flat", "fixed"],
      link: { label: "Open Commission rules", to: "/admin/affiliates/commission-rules" },
      blocks: [
        {
          type: "p",
          text: "Each paid course earns one commission. The most specific matching rule decides the rate; without one, the affiliate's own rate or the course's rate applies, then the programme default.",
        },
        {
          type: "p",
          text: `Creating and editing rules needs the commission-rules permissions (Super Admin by default). Where Admins may set rates, they're limited to ${pct(f.maxCommissionRate)} for affiliates and ${pkr(f.maxFixedCommission)} for flat rules.`,
        },
        {
          type: "tip",
          text: `New commissions are pending for ${days(f.validationDays)} days (the refund window) before they become available to pay out.`,
        },
      ],
    },
    {
      slug: "approve-payouts",
      title: "How payouts move",
      category: "commissions",
      summary: "From request to paid — and who can approve and send payouts.",
      keywords: ["payout", "approve", "reject", "processing", "paid", "withdrawal", "bank"],
      link: { label: "Open Payouts", to: "/admin/payouts" },
      blocks: [
        {
          type: "p",
          text: "A payout moves through: Pending → Under review → Approved → Processing → Paid. It can be Rejected or Cancelled before it's paid (the amount returns to the wallet), or marked Failed if the transfer doesn't go through.",
        },
        {
          type: "p",
          text: `Affiliates and sales agents request payouts from their available balance (from ${pkr(f.minPayout)}). Approving, sending and cancelling payouts need the payout permissions — Finance and the Super Admin by default. Admins can follow progress on the Payouts page.`,
        },
      ],
    },
    {
      slug: "transaction-ledger",
      title: "Reading the transaction ledger",
      category: "wallets",
      summary: "Payments, refunds, commissions, payouts and adjustments in one place.",
      keywords: ["transaction", "ledger", "export", "credit", "debit", "history", "wallet"],
      link: { label: "Open Transactions", to: "/admin/transactions" },
      blocks: [
        {
          type: "p",
          text: "Transactions lists money moving through the platform: course payments and refunds, commissions, payouts, wallet adjustments and loyalty points — the record types your role may view.",
        },
        {
          type: "list",
          items: [
            "Filter by type, status, person and date range, then export what you see.",
            "Select a row to see its details and jump to the related order, payout or wallet.",
            "Wallet balances are on Wallets. Manual wallet adjustments are a Super Admin task by default.",
          ],
        },
      ],
    },
    {
      slug: "adjust-points",
      title: "Adjusting loyalty points",
      category: "loyalty",
      summary: `Add or remove up to ${num(f.loyaltyAdjustLimit)} points for a learner (with permission).`,
      keywords: ["points", "loyalty", "adjust", "add points", "remove points"],
      link: { label: "Open Loyalty", to: "/admin/loyalty" },
      blocks: [
        {
          type: "p",
          text: "Adjusting points needs the loyalty-adjust permission (Super Admin by default).",
        },
        {
          type: "steps",
          items: [
            "Go to Loyalty → Points activity and select Adjust points.",
            "Pick the learner, then choose add or remove.",
            "Enter the points and a reason.",
            "Confirm — the change appears in the learner's points history.",
          ],
        },
        {
          type: "p",
          text: `Admins can adjust up to ${num(f.loyaltyAdjustLimit)} points at once, and you can't remove more points than the learner has available. Points expire after ${num(f.loyaltyExpiryMonths)} months without loyalty activity.`,
        },
      ],
    },
    {
      slug: "redemptions",
      title: "Reward redemptions",
      category: "loyalty",
      summary: "Which redemptions need review, and how they're approved or rejected.",
      keywords: ["redemption", "reward", "approve", "voucher", "pending"],
      link: { label: "Open Redemptions", to: "/admin/loyalty/redemptions" },
      blocks: [
        {
          type: "p",
          text: "Redemptions within the auto-approve limit in Loyalty settings are approved automatically. Larger ones, and physical rewards when that setting is on, wait for review under Pending.",
        },
        {
          type: "steps",
          items: [
            "Open Loyalty → Redemptions and choose Pending.",
            "Check the learner's balance and the reward.",
            "Approve and deliver it, or reject with a reason — rejected points go back to the learner.",
          ],
        },
        {
          type: "tip",
          text: "Reviewing redemptions needs the redemptions permission (Super Admin by default).",
        },
      ],
    },
    {
      slug: "export-reports",
      title: "Exporting reports",
      category: "reports",
      summary: "Download sales, partner, commission, payout and loyalty reports.",
      keywords: ["report", "export", "csv", "excel", "pdf", "download"],
      link: { label: "Open Reports", to: "/admin/reports" },
      blocks: [
        {
          type: "steps",
          items: [
            "Open Reports and pick a report type.",
            "Set the date range and any filters.",
            "Select Export and choose CSV, Excel or PDF.",
          ],
        },
        {
          type: "p",
          text: "Exports contain only what your role may see, and each export is recorded in the activity log.",
        },
      ],
    },
    {
      slug: "analytics-comparison",
      title: "Comparing periods in Analytics",
      category: "reports",
      summary: "Compare a date range with the previous period.",
      keywords: ["analytics", "compare", "period", "trend", "chart"],
      link: { label: "Open Analytics", to: "/admin/analytics" },
      blocks: [
        {
          type: "p",
          text: "Pick a date range at the top of Analytics. Figures are compared with the previous period of the same length, and every chart updates together.",
        },
        {
          type: "tip",
          text: "Longer ranges (90 days or more) give smoother trends. Use short ranges to check a specific campaign.",
        },
      ],
    },
    {
      slug: "account-security",
      title: "Keeping your account secure",
      category: "account",
      summary: "Change your password and sign out of other devices.",
      keywords: ["password", "security", "sessions", "sign out", "devices", "2fa"],
      link: { label: "Open your profile", to: "/admin/profile" },
      blocks: [
        {
          type: "steps",
          items: [
            "Open your profile and go to Security.",
            "Change your password — use a long one you don't use anywhere else.",
            "Review where you're signed in and sign out of devices you don't recognise.",
          ],
        },
        {
          type: "tip",
          text: "Turn on two-factor authentication under Profile → Security so each new sign-in also needs an authenticator code. If you think someone else used your account, change your password and send a support request.",
        },
      ],
    },
    {
      slug: "notification-settings",
      title: "Choosing your notification settings",
      category: "account",
      summary: "Pick which notifications reach you in the panel.",
      keywords: ["notification", "email", "bell", "alerts"],
      link: {
        label: "Open notification settings",
        to: "/admin/settings",
        search: { section: "notifications" },
      },
      blocks: [
        {
          type: "p",
          text: "In Settings → Notifications, turn in-app notifications on or off for each category. Security and system alerts always stay on.",
        },
        {
          type: "p",
          text: "Email delivery isn't set up on the platform yet, so notifications appear in the panel only.",
        },
      ],
    },
    {
      slug: "support-requests",
      title: "Sending a support request",
      category: "getting-started",
      summary: "Ask the Super Admin for help, follow the conversation and attach files.",
      keywords: ["support", "request", "ticket", "contact", "help", "attachment"],
      link: { label: "Contact support", to: "/admin/help", search: { view: "contact" } },
      blocks: [
        {
          type: "steps",
          items: [
            "Open Help & Support → Contact Support.",
            "Choose a category and priority, describe what's going on and attach screenshots or files if they help.",
            "Send it. Replies appear on the request and in your notifications.",
          ],
        },
        {
          type: "p",
          text: "Requests from Admins go to the Super Admin. You can add messages to your request at any time — replying to a resolved request reopens it.",
        },
        {
          type: "tip",
          text: "Requests from learners, affiliates and sales agents arrive in Communication → Support Requests if your role can view support.",
        },
      ],
    },
  ];

  const faqs: Omit<HelpFaq, "id">[] = [
    {
      category: "getting-started",
      question: "Why can't I see Users & Roles or Platform Settings?",
      answer:
        "Those are Super Admin responsibilities. Admins manage day-to-day operations; users, roles and platform configuration stay with a Super Admin.",
      articleSlug: "admin-permissions",
    },
    {
      category: "getting-started",
      question: "What happens when something is above my limit?",
      answer:
        "The action is refused with a message saying a Super Admin is needed. Send a support request with the details and the Super Admin can do it for you.",
      articleSlug: "admin-permissions",
    },
    {
      category: "getting-started",
      question: "Can I change the page I see after signing in?",
      answer: "Yes. Go to Settings and choose your start page.",
      articleSlug: "admin-panel-tour",
    },
    {
      category: "students",
      question: "Can I import students who are already on the platform?",
      answer:
        "Rows with an email that already exists are skipped, so nobody is duplicated or overwritten.",
      articleSlug: "add-import-students",
    },
    {
      category: "students",
      question: "Does cancelling an enrollment refund the student?",
      answer: "No. Refunds are made from the order. Cancel the enrollment, then refund the order.",
      articleSlug: "manage-enrollments",
    },
    {
      category: "orders",
      question: `How do I refund more than ${pkr(f.refundLimit)}?`,
      answer: `Admins can refund up to ${pkr(f.refundLimit)} at a time. For more, ask a Super Admin — send a support request with the order number.`,
      articleSlug: "refund-an-order",
    },
    {
      category: "orders",
      question: "What happens to the affiliate's commission when I refund an order?",
      answer:
        "It's reduced in proportion to the refund; a full refund reverses it. If the commission was already in the affiliate's wallet, the wallet is adjusted too.",
      articleSlug: "refund-an-order",
    },
    {
      category: "partners",
      question: "When does a referral count as converted?",
      answer:
        "When the referred learner pays for a course. Until then it's Registered (or Qualified once an order is placed) and no commission is earned.",
      articleSlug: "referral-rewards",
    },
    {
      category: "partners",
      question: "Do learners get rewards for referring friends?",
      answer:
        "No. Referrals reward affiliate partners with commission; learners have no referral codes or referral points.",
      articleSlug: "referral-rewards",
    },
    {
      category: "commissions",
      question: "When does a commission become payable?",
      answer: `After its ${days(f.validationDays)}-day validation period, if the order wasn't refunded. Then it's Available and can be paid out.`,
      articleSlug: "commission-rules",
    },
    {
      category: "commissions",
      question: "Can I undo a paid payout?",
      answer:
        "No — Paid means the money was sent. If there was a mistake, send a support request with the payout ID so finance can follow up.",
      articleSlug: "approve-payouts",
    },
    {
      category: "wallets",
      question: "Can a wallet balance go negative?",
      answer:
        "Not through normal activity — debits can't take an available balance below zero. Reversals that can't be covered are flagged to a Super Admin.",
      articleSlug: "transaction-ledger",
    },
    {
      category: "wallets",
      question: "How do I export transactions for accounting?",
      answer: "Open Transactions, set the filters and date range you need, then export.",
      articleSlug: "transaction-ledger",
    },
    {
      category: "loyalty",
      question: "Why don't I see every redemption in the Pending list?",
      answer:
        "Redemptions within the auto-approve limit are approved automatically. Only larger ones (and physical rewards, if set) wait for review.",
      articleSlug: "redemptions",
    },
    {
      category: "loyalty",
      question: `How do I create a reward that costs more than ${num(f.loyaltyRewardLimit)} points?`,
      answer: `Admins can price rewards up to ${num(f.loyaltyRewardLimit)} points. For pricier rewards, send a support request with the category “Access & permissions”.`,
      articleSlug: null,
    },
    {
      category: "reports",
      question: "Can I schedule reports to be emailed?",
      answer: "Not yet — export them from Reports whenever you need them.",
      articleSlug: "export-reports",
    },
    {
      category: "account",
      question: "How do I change my sign-in email address?",
      answer:
        "Your sign-in email is changed by a Super Admin. Send a support request with the category “Access & permissions”.",
      articleSlug: null,
    },
    {
      category: "account",
      question: "Is two-factor authentication available?",
      answer:
        "Not yet. Use a strong password and sign out of devices you don't recognise from your profile's Security section.",
      articleSlug: "account-security",
    },
  ];

  return {
    articles: articles.map((a, i) => ({ ...a, id: `KB-${101 + i}` })),
    faqs: faqs.map((q, i) => ({ ...q, id: `FAQ-${i + 1}` })),
  };
}

// ---------------------------------------------------------------------------
// Pure helpers (summaries, search, suggestions)
// ---------------------------------------------------------------------------

function articleText(a: HelpArticle) {
  return a.blocks.map((b) => ("text" in b ? b.text : b.items.join(" "))).join(" ");
}

export function summarize(a: HelpArticle): HelpArticleSummary {
  const words = `${a.summary} ${articleText(a)}`.split(/\s+/).length;
  return {
    id: a.id,
    slug: a.slug,
    title: a.title,
    category: a.category,
    summary: a.summary,
    readMins: Math.max(1, Math.round(words / 180)),
  };
}

/** Every word of the query has to appear somewhere; title and keyword hits rank higher. */
function score(query: string, title: string, keywords: string, body: string) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return 0;
  const t = title.toLowerCase();
  const k = keywords.toLowerCase();
  const b = body.toLowerCase();
  let total = 0;
  for (const term of terms) {
    const s = (t.includes(term) ? 5 : 0) + (k.includes(term) ? 3 : 0) + (b.includes(term) ? 1 : 0);
    if (!s) return 0;
    total += s;
  }
  return total;
}

export function searchHelp(
  content: { articles: HelpArticle[]; faqs: HelpFaq[] },
  query: string,
): HelpSearchResult {
  const q = query.trim();
  if (!q) return { articles: [], faqs: [] };
  return {
    articles: content.articles
      .map((a) => ({
        a,
        s: score(q, a.title, a.keywords.join(" "), `${a.summary} ${articleText(a)}`),
      }))
      .filter((x) => x.s > 0)
      .sort((x, y) => y.s - x.s)
      .map((x) => summarize(x.a)),
    faqs: content.faqs
      .map((f) => ({ f, s: score(q, f.question, "", f.answer) }))
      .filter((x) => x.s > 0)
      .sort((x, y) => y.s - x.s)
      .map((x) => x.f),
  };
}

const STOP_WORDS = new Set(
  "the and for with not can how what why does doesn isn into from this that have has was are about question please help issue problem".split(
    " ",
  ),
);

/** Guides related to a support request subject (looser than search). */
export function suggestHelp(articles: HelpArticle[], subject: string): HelpArticleSummary[] {
  const terms = subject
    .toLowerCase()
    .split(/[^a-z0-9-]+/)
    .filter((t) => t.length > 2 && !STOP_WORDS.has(t));
  if (!terms.length) return [];
  return articles
    .map((a) => {
      const title = a.title.toLowerCase();
      const keys = a.keywords.join(" ").toLowerCase();
      return {
        a,
        s: terms.reduce(
          (sum, t) => sum + (title.includes(t) ? 3 : 0) + (keys.includes(t) ? 2 : 0),
          0,
        ),
      };
    })
    .filter((x) => x.s >= 3)
    .sort((x, y) => y.s - x.s)
    .slice(0, 3)
    .map((x) => summarize(x.a));
}
