/**
 * Sales Agent Help content: FAQs and the Sales Guide, matching how the sales portal really works
 * (lead pipeline, orders whose payments TST verifies, commission validation, payouts you request).
 * Figures come from the server (`HelpFacts`: the agent's own rate, validation and refund-window
 * days, payout minimum, monthly revenue target). No promised timings, prices or schedules.
 */
import type { HelpFacts } from "@/api/help";

export type FaqCategory =
  "getting-started" | "leads" | "customers" | "orders" | "commissions" | "targets" | "payouts";

/** A page in the portal an answer points to. */
export type HelpLink = {
  label: string;
  to:
    | "/sales-agent/dashboard"
    | "/sales-agent/leads"
    | "/sales-agent/customers"
    | "/sales-agent/orders"
    | "/sales-agent/enrollments"
    | "/sales-agent/commissions"
    | "/sales-agent/wallet"
    | "/sales-agent/payouts"
    | "/sales-agent/transactions"
    | "/sales-agent/targets"
    | "/sales-agent/performance"
    | "/sales-agent/notifications"
    | "/sales-agent/profile"
    | "/sales-agent/settings";
};

export interface SalesFaq {
  id: string;
  category: FaqCategory;
  question: string;
  answer: string;
  link: HelpLink | null;
}

export type GuideBlock =
  | { type: "p"; text: string }
  | { type: "steps"; items: string[] }
  | { type: "list"; items: string[] }
  | { type: "tip"; text: string };

export interface GuideChapter {
  slug: string;
  title: string;
  summary: string;
  readMins: number;
  blocks: GuideBlock[];
  link: HelpLink | null;
}

export interface HelpSearchResult {
  faqs: SalesFaq[];
  chapters: GuideChapter[];
}

export const FAQ_CATEGORIES: { key: FaqCategory; label: string; description: string }[] = [
  { key: "getting-started", label: "Getting Started", description: "How selling with TST works." },
  {
    key: "leads",
    label: "Leads & Follow-ups",
    description: "Your pipeline, stages and reminders.",
  },
  { key: "customers", label: "Customers", description: "Customers and their enrolments." },
  { key: "orders", label: "Orders & Payments", description: "Recording sales and payments." },
  { key: "commissions", label: "Commissions", description: "What you earn and when." },
  { key: "targets", label: "Targets", description: "Your monthly targets and progress." },
  { key: "payouts", label: "Payouts", description: "Your wallet and requesting payouts." },
];

/** Guide chapter slugs (stable — used in URLs). */
export const GUIDE_SLUGS = [
  "welcome",
  "daily-routine",
  "pipeline",
  "closing",
  "commission",
  "targets",
  "get-paid",
  "rules",
];

export const POPULAR_SEARCHES = ["commission", "payout", "follow-up", "payment", "target"];

/** FAQs shown on the Help Center (common questions — chosen, not measured). */
export const POPULAR_FAQS = ["FAQ-201", "FAQ-205", "FAQ-211", "FAQ-215", "FAQ-217", "FAQ-220"];

const pkr = (n: number | null | undefined) =>
  n == null ? null : `PKR ${n.toLocaleString("en-US")}`;

export function buildSalesHelp(f: HelpFacts): { faqs: SalesFaq[]; chapters: GuideChapter[] } {
  const rate = f.ownRate != null ? `${f.ownRate}%` : "your commission rate";
  const days = f.validationDays ?? 7;
  const refund = f.refundWindowDays ?? 5;
  const min = pkr(f.minPayout) ?? "the minimum";
  const target = pkr(f.monthlyTarget);

  const faqs: Omit<SalesFaq, "id">[] = [
    // Getting started
    {
      category: "getting-started",
      question: "How does selling with TST work?",
      answer: `Leads are assigned to you (or you add your own). You contact them, move them through your pipeline and record an order when they enrol. You earn ${rate} of each sale; it's pending for ${days} days, then credited to your wallet, and you can request a payout.`,
      link: { label: "Open your dashboard", to: "/sales-agent/dashboard" },
    },
    {
      category: "getting-started",
      question: "What should I do every morning?",
      answer:
        "Open the Dashboard to see follow-ups due, anything overdue and new leads waiting for a first call. Work through today's follow-ups, then call your new leads.",
      link: { label: "Open your dashboard", to: "/sales-agent/dashboard" },
    },
    {
      category: "getting-started",
      question: "Can other agents see my leads or earnings?",
      answer:
        "No. Your leads, customers, orders, commission and wallet are your own. TST staff see team figures.",
      link: null,
    },
    {
      category: "getting-started",
      question: "How do I stop some notifications?",
      answer:
        "Settings → Notifications lets you switch new lead, follow-up, order, commission, payout and target notifications on or off. Notifications appear in the portal — email delivery isn't set up yet.",
      link: { label: "Notification settings", to: "/sales-agent/settings" },
    },
    // Leads
    {
      category: "leads",
      question: "What do the pipeline stages mean?",
      answer:
        "New (not contacted yet) → Contacted → Interested → Follow-up (call booked) → Qualified (ready to enrol) → Converted, or Lost. Converted and Lost are closed stages.",
      link: { label: "Open your pipeline", to: "/sales-agent/leads" },
    },
    {
      category: "leads",
      question: "How do I move a lead to another stage?",
      answer:
        "Open the lead or use its menu in the pipeline and choose the new stage. Converting a lead records an order for its course; marking it lost asks for a reason.",
      link: { label: "Open your pipeline", to: "/sales-agent/leads" },
    },
    {
      category: "leads",
      question: "How do follow-up reminders work?",
      answer:
        "Book a follow-up on the lead and it appears on your dashboard when it's due; a notification reminds you shortly before. Missed follow-ups show as overdue.",
      link: { label: "Open your dashboard", to: "/sales-agent/dashboard" },
    },
    {
      category: "leads",
      question: "Can I reopen a lost lead?",
      answer:
        "Yes — move it back into an open stage. Its history and the reason it was lost stay on the timeline.",
      link: null,
    },
    // Customers
    {
      category: "customers",
      question: "When does a lead become a customer?",
      answer:
        "When you record their first order — converting a lead creates the order and makes them your customer.",
      link: { label: "Open Customers", to: "/sales-agent/customers" },
    },
    {
      category: "customers",
      question: "How are customers enrolled on a course?",
      answer:
        "Once their payment is verified by TST, the course enrolment becomes active. You can follow it on the Enrollments page.",
      link: { label: "Open Enrollments", to: "/sales-agent/enrollments" },
    },
    // Orders
    {
      category: "orders",
      question: "How do I record a sale?",
      answer:
        "Orders → Create Order: choose the lead or customer, the course, any discount, the payment method and whether they've paid in full, partly or not yet.",
      link: { label: "Create an order", to: "/sales-agent/orders" },
    },
    {
      category: "orders",
      question: "Why does a payment I recorded show as awaiting verification?",
      answer:
        "Payments recorded by sales agents are checked by TST before they count. Once verified, the order shows as paid and your commission starts.",
      link: { label: "Open Orders", to: "/sales-agent/orders" },
    },
    {
      category: "orders",
      question: "A customer paid the rest of their balance. What do I do?",
      answer:
        "Open the order and choose Mark as paid. The payment is recorded and waits for TST to verify it.",
      link: { label: "Open Orders", to: "/sales-agent/orders" },
    },
    {
      category: "orders",
      question: "Can I give a discount?",
      answer:
        "You can enter a discount on the order; your commission is worked out on the amount after the discount. If a discount isn't allowed, the order form tells you.",
      link: null,
    },
    {
      category: "orders",
      question: "What happens when an order is refunded?",
      answer:
        "The sale no longer counts towards your revenue or target, and its commission is reduced or reversed. If it was already in your wallet, the wallet is adjusted.",
      link: { label: "See your transactions", to: "/sales-agent/transactions" },
    },
    // Commissions
    {
      category: "commissions",
      question: "How much commission do I earn?",
      answer: `${rate} of each sale's amount after discount, locked in when the sale is recorded. The amount is shown on every commission.`,
      link: { label: "See your commissions", to: "/sales-agent/commissions" },
    },
    {
      category: "commissions",
      question: "Why is my commission pending?",
      answer: `Each commission is pending for ${days} days after the payment is verified — the first ${refund} days are the customer's refund window. Then it becomes available in your wallet.`,
      link: { label: "Open Commissions", to: "/sales-agent/commissions" },
    },
    {
      category: "commissions",
      question: "What do reversed and cancelled mean?",
      answer:
        "Reversed: the customer was refunded, so the commission (or part of it) was taken back. Cancelled: it was voided before becoming payable, for example because the order was cancelled.",
      link: { label: "See your commissions", to: "/sales-agent/commissions" },
    },
    // Targets
    {
      category: "targets",
      question: "What's my monthly target?",
      answer: target
        ? `Your revenue target this month is ${target}, set by TST. Targets for orders, customers and conversions may be set too. Refunded orders don't count.`
        : "TST hasn't set a revenue target for you this month. When one is set, it appears on the Targets page.",
      link: { label: "Open Targets", to: "/sales-agent/targets" },
    },
    {
      category: "targets",
      question: "How is my progress worked out?",
      answer:
        "From your verified sales this month. The Targets page compares your progress with where an even pace would put you today.",
      link: { label: "Open Targets", to: "/sales-agent/targets" },
    },
    // Payouts
    {
      category: "payouts",
      question: "How do I get paid?",
      answer: `Available commission is credited to your wallet. Request a payout from the Wallet or Payouts page — any amount from ${min} up to your available balance.`,
      link: { label: "Open Payouts", to: "/sales-agent/payouts" },
    },
    {
      category: "payouts",
      question: "What happens after I request a payout?",
      answer:
        "TST reviews and approves it, then sends the payment. You can follow each step on the Payouts page. If it's rejected, the amount goes back to your wallet.",
      link: { label: "See your payouts", to: "/sales-agent/payouts" },
    },
    {
      category: "payouts",
      question: "Can I cancel a payout request?",
      answer:
        "Yes, while it's still pending: open it on the Payouts page and cancel. The amount goes back to your wallet.",
      link: { label: "Open Payouts", to: "/sales-agent/payouts" },
    },
  ];

  const chapters: GuideChapter[] = [
    {
      slug: "welcome",
      title: "Welcome to TST Sales",
      summary: "What you earn and how a lead becomes money in your wallet.",
      readMins: 2,
      link: { label: "Open your dashboard", to: "/sales-agent/dashboard" },
      blocks: [
        {
          type: "p",
          text: `As a TST sales agent you sell TST courses and earn ${rate} of each sale.`,
        },
        {
          type: "steps",
          items: [
            "A lead is assigned to you (or you add one).",
            "You contact them, book follow-ups and qualify them.",
            "They enrol — you record the order and they become your customer.",
            `Once TST verifies the payment, the commission is pending for ${days} days, then available in your wallet.`,
            "You request a payout when you're ready.",
          ],
        },
        {
          type: "tip",
          text: "Everything you see in the portal is your own work — other agents can't see your leads or earnings.",
        },
      ],
    },
    {
      slug: "daily-routine",
      title: "Your daily routine",
      summary: "Start with follow-ups, then new leads, then log everything.",
      readMins: 2,
      link: { label: "Open your dashboard", to: "/sales-agent/dashboard" },
      blocks: [
        {
          type: "steps",
          items: [
            "Check the Dashboard for follow-ups due, overdue ones and new leads.",
            "Make today's follow-up calls and mark each one done.",
            "Contact new leads while they're warm.",
            "Log every call on the lead, so the timeline stays complete.",
            "Book the next follow-up before you hang up.",
          ],
        },
      ],
    },
    {
      slug: "pipeline",
      title: "Work your pipeline",
      summary: "Move leads from New to Converted, and know when to let one go.",
      readMins: 2,
      link: { label: "Open Leads", to: "/sales-agent/leads" },
      blocks: [
        {
          type: "list",
          items: [
            "New — assigned, not contacted yet.",
            "Contacted — you've spoken at least once.",
            "Interested — they want the course.",
            "Follow-up — a call is booked.",
            "Qualified — ready to enrol.",
            "Converted / Lost — closed.",
          ],
        },
        {
          type: "tip",
          text: "When you mark a lead lost, pick an honest reason — Performance uses them to show what's costing you sales.",
        },
      ],
    },
    {
      slug: "closing",
      title: "Close the sale",
      summary: "Record the order and the payment.",
      readMins: 2,
      link: { label: "Create an order", to: "/sales-agent/orders" },
      blocks: [
        {
          type: "steps",
          items: [
            "Convert the lead (or use Orders → Create Order).",
            "Confirm the course; add a discount only if needed.",
            "Record how they're paying: in full, partly, or not yet.",
            "TST verifies the payment; the enrolment then becomes active.",
          ],
        },
        {
          type: "p",
          text: "When the rest of a balance arrives, mark the order as paid — that payment is verified too.",
        },
      ],
    },
    {
      slug: "commission",
      title: "Understand your commission",
      summary: "Pending, available and paid — and why some are reversed.",
      readMins: 2,
      link: { label: "Open Commissions", to: "/sales-agent/commissions" },
      blocks: [
        {
          type: "steps",
          items: [
            `Pending — ${days} days after the payment is verified (including the ${refund}-day refund window).`,
            "Available — credited to your wallet.",
            "Paid — sent to you in a payout.",
          ],
        },
        { type: "p", text: "If the customer is refunded, the commission is reduced or reversed." },
      ],
    },
    {
      slug: "targets",
      title: "Hit your target",
      summary: "Read your progress and plan the rest of the month.",
      readMins: 2,
      link: { label: "Open Targets", to: "/sales-agent/targets" },
      blocks: [
        {
          type: "p",
          text: target
            ? `Your revenue target this month is ${target}. Targets for orders, customers and conversions may be set alongside it.`
            : "Your monthly targets are set by TST and shown on the Targets page.",
        },
        {
          type: "list",
          items: [
            "The progress bar shows where an even pace would put you today.",
            "Performance shows which courses and lead sources earn you the most.",
          ],
        },
      ],
    },
    {
      slug: "get-paid",
      title: "Get paid",
      summary: "Your wallet balance and requesting a payout.",
      readMins: 1,
      link: { label: "Open your wallet", to: "/sales-agent/wallet" },
      blocks: [
        {
          type: "steps",
          items: [
            "Go to Wallet or Payouts → Request Payout.",
            `Enter an amount between ${min} and your available balance.`,
            "Choose the payout method and submit.",
            "TST reviews and sends it — track it on the Payouts page.",
          ],
        },
        { type: "tip", text: "Every credit and debit is in Transactions." },
      ],
    },
    {
      slug: "rules",
      title: "Sales rules and good practice",
      summary: "How to sell TST courses honestly and keep your commission safe.",
      readMins: 1,
      link: null,
      blocks: [
        {
          type: "list",
          items: [
            "Don't promise dates, pass rates or discounts TST hasn't confirmed.",
            "Record every sale in the portal — sales made outside it earn no commission.",
            "Keep customer details private; never share them outside TST.",
          ],
        },
        {
          type: "p",
          text: "Breaking the rules can lead to commission being cancelled or your account being suspended.",
        },
      ],
    },
  ];

  return { faqs: faqs.map((q, i) => ({ id: `FAQ-${201 + i}`, ...q })), chapters };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ");
const score = (text: string, terms: string[]) => {
  const hay = norm(text);
  return terms.reduce((n, t) => n + (hay.includes(t) ? 1 : 0), 0);
};

/** FAQs and guide chapters matching a query (best first). */
export function searchHelp(
  content: { faqs: SalesFaq[]; chapters: GuideChapter[] },
  query: string,
): HelpSearchResult {
  const terms = norm(query)
    .split(/\s+/)
    .filter((t) => t.length > 1);
  if (!terms.length) return { faqs: [], chapters: [] };
  return {
    faqs: content.faqs
      .map((f) => ({ f, s: score(f.question, terms) * 2 + score(f.answer, terms) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.f),
    chapters: content.chapters
      .map((c) => ({
        c,
        s:
          score(c.title, terms) * 2 +
          score(c.summary, terms) +
          score(c.blocks.map((b) => ("text" in b ? b.text : b.items.join(" "))).join(" "), terms),
      }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.c),
  };
}
