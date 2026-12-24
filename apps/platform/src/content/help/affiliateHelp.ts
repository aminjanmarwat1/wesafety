/**
 * Affiliate Help content: FAQs and the Affiliate Guide, matching how the partner programme really
 * works (links land on sign-up / sign-in, last-click attribution, validation, payouts you
 * request). Figures come from the server (`HelpFacts`: the affiliate's own rate, validation and
 * attribution days, payout minimum). Nothing invented: no promised timings, prices or schedules.
 */
import type { HelpFacts } from "@/api/help";

export type FaqCategory =
  "getting-started" | "referral-links" | "commissions" | "payouts" | "courses" | "account";

/** A page in the portal an answer points to. */
export type HelpLink = {
  label: string;
  to:
    | "/affiliate/dashboard"
    | "/affiliate/referral-links"
    | "/affiliate/referrals"
    | "/affiliate/commissions"
    | "/affiliate/wallet"
    | "/affiliate/payouts"
    | "/affiliate/transactions"
    | "/affiliate/performance"
    | "/affiliate/notifications"
    | "/affiliate/profile"
    | "/affiliate/settings";
};

export interface AffiliateFaq {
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
  faqs: AffiliateFaq[];
  chapters: GuideChapter[];
}

export const FAQ_CATEGORIES: { key: FaqCategory; label: string; description: string }[] = [
  {
    key: "getting-started",
    label: "Getting Started",
    description: "How the programme works and your first steps.",
  },
  {
    key: "referral-links",
    label: "Referral Links",
    description: "Creating, sharing and tracking your links.",
  },
  {
    key: "commissions",
    label: "Commissions",
    description: "What you earn, validation and statuses.",
  },
  { key: "payouts", label: "Payouts", description: "Requesting payouts and payment details." },
  { key: "courses", label: "Courses", description: "What you can promote." },
  { key: "account", label: "Account", description: "Your profile, settings and security." },
];

/** Guide chapter slugs (stable — used in URLs). */
export const GUIDE_SLUGS = [
  "welcome",
  "set-up",
  "links",
  "tracking",
  "commissions",
  "get-paid",
  "rules",
];

export const POPULAR_SEARCHES = [
  "payout",
  "validation",
  "referral link",
  "minimum",
  "self-referral",
];

/** FAQs shown on the Help Center (common questions — chosen, not measured). */
export const POPULAR_FAQS = ["FAQ-101", "FAQ-105", "FAQ-109", "FAQ-110", "FAQ-113", "FAQ-114"];

const pkr = (n: number | undefined) =>
  n === undefined ? "the minimum" : `PKR ${n.toLocaleString("en-US")}`;

export function buildAffiliateHelp(f: HelpFacts): {
  faqs: AffiliateFaq[];
  chapters: GuideChapter[];
} {
  const days = f.validationDays ?? 14;
  const window = f.attributionDays ?? 30;
  const min = pkr(f.minPayout);
  const rate =
    f.ownRate !== undefined && f.ownRate !== null
      ? `your rate of ${f.ownRate}%`
      : "the commission rate for the course (shown on each commission)";

  const faqs: Omit<AffiliateFaq, "id">[] = [
    // Getting started
    {
      category: "getting-started",
      question: "How does the TST affiliate programme work?",
      answer: `Share your referral links. When someone signs up through one and pays for a course, you earn commission at ${rate}. It's validated for ${days} days, then becomes available in your wallet, and you request a payout when you're ready.`,
      link: { label: "Open your dashboard", to: "/affiliate/dashboard" },
    },
    {
      category: "getting-started",
      question: "What should I do first?",
      answer:
        "Check your profile and payment details, then create a referral link for each place you share — your YouTube channel, a WhatsApp group, your blog. Separate links show you which channel works best.",
      link: { label: "Create a referral link", to: "/affiliate/referral-links" },
    },
    {
      category: "getting-started",
      question: "What do clicks, referrals and conversions mean?",
      answer:
        "A click is a visit through your link. A referral becomes a learner when that person signs up. A conversion is when they pay for a course — that's when you earn commission.",
      link: { label: "See your performance", to: "/affiliate/performance" },
    },
    {
      category: "getting-started",
      question: "Where can I see how I'm doing?",
      answer:
        "The Dashboard shows your recent results at a glance. Performance compares date ranges, with trends and your top courses and links.",
      link: { label: "Open Performance", to: "/affiliate/performance" },
    },
    // Referral links
    {
      category: "referral-links",
      question: "How do I create a referral link?",
      answer:
        "Go to Referral Links → Create link. Name it after where you'll share it, choose whether it opens the learner sign-up or sign-in page, and optionally pick a course. You can also choose your own code.",
      link: { label: "Go to Referral Links", to: "/affiliate/referral-links" },
    },
    {
      category: "referral-links",
      question: "How long does a click stay linked to me?",
      answer: `${window} days, on a last-click basis: if someone clicks your link and signs up within ${window} days, they're your referral — unless they used another partner's link or code more recently. Their orders count for you for ${window} days after they sign up.`,
      link: null,
    },
    {
      category: "referral-links",
      question: "Can I change a link after sharing it?",
      answer:
        "You can rename it, change its course or landing page, or turn it off. The code can't change, so the URL people already have keeps working while the link is on. Turned-off links stop tracking but keep their history. Your default link can't be turned off.",
      link: { label: "Manage your links", to: "/affiliate/referral-links" },
    },
    {
      category: "referral-links",
      question: "Why don't my own clicks count?",
      answer:
        "Clicks you make on your own links while signed in to the portal aren't counted, so testing your links doesn't inflate your numbers. Repeat clicks from the same visitor within a day count once.",
      link: null,
    },
    // Commissions
    {
      category: "commissions",
      question: "How much commission do I earn?",
      answer: `Commission is earned on each paid course in an order from a learner you referred, at ${rate}. The exact rate and amount are shown on every commission.`,
      link: { label: "See your commissions", to: "/affiliate/commissions" },
    },
    {
      category: "commissions",
      question: "Why is my commission pending?",
      answer: `Every commission is validated for ${days} days in case the order is refunded. After that it becomes available and moves into your wallet balance.`,
      link: { label: "Open Commissions", to: "/affiliate/commissions" },
    },
    {
      category: "commissions",
      question: "What do reversed and cancelled mean?",
      answer:
        "Reversed: the learner was refunded, so the commission (or part of it) was taken back. Cancelled: it was voided before becoming payable — for example the order was cancelled or the referral was rejected.",
      link: null,
    },
    {
      category: "commissions",
      question: "Can I refer myself or my family?",
      answer:
        "Signing up through your own link with your own email or phone is a self-referral and is rejected automatically. Referring friends and family is fine as long as they sign up and pay with their own account.",
      link: null,
    },
    {
      category: "commissions",
      question: "A learner I referred isn't showing up. What do I do?",
      answer: `Check Referrals first. If they clicked your link more than ${window} days before signing up, or used another partner's link or code later, they won't be credited to you. Still missing? Send a support request with their name and the date.`,
      link: { label: "Check your referrals", to: "/affiliate/referrals" },
    },
    // Payouts
    {
      category: "payouts",
      question: "When do I get paid?",
      answer: `When you request a payout. Once your available balance is at least ${min}, go to Payouts → Request Payout. Requests are reviewed by TST and then paid to your payout account.`,
      link: { label: "Open Payouts", to: "/affiliate/payouts" },
    },
    {
      category: "payouts",
      question: "What's the minimum payout?",
      answer: `${min}. Below that, your balance stays in your wallet until it reaches the minimum.`,
      link: { label: "Check your wallet", to: "/affiliate/wallet" },
    },
    {
      category: "payouts",
      question: "Which payout methods can I use?",
      answer:
        "Bank transfer, JazzCash or Easypaisa. Add or change your payout details on your Profile — the account title should match your partner name.",
      link: { label: "Edit payout details", to: "/affiliate/profile" },
    },
    {
      category: "payouts",
      question: "What happens if a payout is rejected?",
      answer:
        "The amount goes back to your available balance and the request shows the reason. Fix the issue (often the account details) and request again.",
      link: { label: "See your payouts", to: "/affiliate/payouts" },
    },
    {
      category: "payouts",
      question: "Can I cancel a payout request?",
      answer:
        "Yes, while it's still pending. Open it on the Payouts page and cancel — the amount goes back to your available balance.",
      link: { label: "Open Payouts", to: "/affiliate/payouts" },
    },
    // Courses
    {
      category: "courses",
      question: "Which courses can I promote?",
      answer:
        "Any published TST course. When you create a link you can point it at a specific course — the course list there is always current.",
      link: { label: "Create a course link", to: "/affiliate/referral-links" },
    },
    {
      category: "courses",
      question: "Do discounts change my commission?",
      answer:
        "Percentage commissions are worked out on what the learner actually paid for the course, after any discount.",
      link: null,
    },
    // Account
    {
      category: "account",
      question: "How do I update my details?",
      answer:
        "Go to Profile to change your phone, city, photo and payout details. Your partner code and sign-in email can only be changed by TST — send a support request.",
      link: { label: "Open your profile", to: "/affiliate/profile" },
    },
    {
      category: "account",
      question: "How do I change my password or sign out of a device?",
      answer:
        "Go to Settings → Security to change your password and to sign out of devices you don't recognise. Send a support request if you think someone else used your account.",
      link: { label: "Security settings", to: "/affiliate/settings" },
    },
    {
      category: "account",
      question: "How do I stop some notifications?",
      answer:
        "Settings → Notifications lets you turn referral, commission and payout notifications on or off. Notifications appear in the portal — email delivery isn't set up yet.",
      link: { label: "Notification settings", to: "/affiliate/settings" },
    },
  ];

  const chapters: GuideChapter[] = [
    {
      slug: "welcome",
      title: "Welcome to the programme",
      summary: "What you earn, and how a referral becomes money in your account.",
      readMins: 2,
      link: { label: "Open your dashboard", to: "/affiliate/dashboard" },
      blocks: [
        {
          type: "p",
          text: `As a TST affiliate partner you earn commission at ${rate} on every course paid for by a learner you referred.`,
        },
        {
          type: "steps",
          items: [
            "Someone clicks one of your links (or enters your code).",
            `They sign up within ${window} days — they're now your referral.`,
            "They pay for a course — that's a conversion, and you earn commission.",
            `After ${days} days of validation, the commission becomes available in your wallet.`,
            `Request a payout once your available balance is at least ${min}.`,
          ],
        },
        {
          type: "tip",
          text: "Everything in the portal is your own data — no other partner can see it, and you can't see theirs.",
        },
      ],
    },
    {
      slug: "set-up",
      title: "Set up your account",
      summary: "Check your profile, add payout details and choose your notifications.",
      readMins: 2,
      link: { label: "Open your profile", to: "/affiliate/profile" },
      blocks: [
        { type: "p", text: "A few minutes of set-up makes sure you get paid without delays." },
        {
          type: "steps",
          items: [
            "Open Profile and check your name, phone and city.",
            "Add your payout details — the account title should match your partner name.",
            "In Settings → Notifications, pick what you'd like to hear about.",
          ],
        },
      ],
    },
    {
      slug: "links",
      title: "Create and share referral links",
      summary: "One link per channel, landing where your audience should start.",
      readMins: 2,
      link: { label: "Go to Referral Links", to: "/affiliate/referral-links" },
      blocks: [
        {
          type: "p",
          text: "Your partner code works on its own, but separate links for each channel show you what's working.",
        },
        {
          type: "steps",
          items: [
            "Go to Referral Links → Create link.",
            "Name it after the place you'll share it, e.g. “Instagram bio”.",
            "Choose the landing page: learner sign-up (new learners) or sign-in (existing learners).",
            "Optionally pick a course, then copy the link and share it.",
          ],
        },
      ],
    },
    {
      slug: "tracking",
      title: "Track referrals and performance",
      summary: "Follow each sign-up and find your best channels.",
      readMins: 2,
      link: { label: "Open Performance", to: "/affiliate/performance" },
      blocks: [
        {
          type: "p",
          text: "Referrals lists the people who came through you and their stage: clicked, registered, qualified (order placed), converted (paid), or rejected / expired.",
        },
        {
          type: "list",
          items: [
            "Dashboard — your recent results at a glance.",
            "Referrals — each referral, its link and order.",
            "Performance — trends, top courses and top links.",
            "Notifications — a heads-up when a referral converts.",
          ],
        },
        {
          type: "tip",
          text: "Compare conversion rates, not just clicks: a smaller channel that converts well can earn more.",
        },
      ],
    },
    {
      slug: "commissions",
      title: "Understand your commissions",
      summary: "Pending, available, paid — and why some are reversed.",
      readMins: 2,
      link: { label: "Open Commissions", to: "/affiliate/commissions" },
      blocks: [
        {
          type: "steps",
          items: [
            `Pending — recorded when the order is paid, then validated for ${days} days.`,
            "Available — validation passed; it's in your wallet balance.",
            "Paid — sent to you in a payout.",
          ],
        },
        {
          type: "p",
          text: "Refunds reverse the commission in proportion. Commissions are cancelled if the order is cancelled or the referral is rejected (for example a self-referral).",
        },
      ],
    },
    {
      slug: "get-paid",
      title: "Get paid",
      summary: "Request a payout from your available balance.",
      readMins: 2,
      link: { label: "Open Payouts", to: "/affiliate/payouts" },
      blocks: [
        {
          type: "steps",
          items: [
            "Go to Payouts → Request Payout.",
            `Enter an amount between ${min} and your available balance.`,
            "Choose the payout method and check the account details.",
            "Submit — TST reviews the request, approves it and sends the payment.",
          ],
        },
        { type: "tip", text: "Every credit and debit is listed in Transactions." },
      ],
    },
    {
      slug: "rules",
      title: "Programme rules and good practice",
      summary: "What's allowed, and how to promote TST responsibly.",
      readMins: 1,
      link: null,
      blocks: [
        {
          type: "list",
          items: [
            "Don't sign up or buy through your own links — self-referrals aren't eligible.",
            "Don't promise discounts or results TST hasn't offered.",
            "Say you're a TST partner when you recommend a course.",
            "Don't send unsolicited messages or spam groups.",
          ],
        },
        {
          type: "p",
          text: "Breaking the rules can lead to referrals being rejected or your account being suspended.",
        },
      ],
    },
  ];

  return { faqs: faqs.map((q, i) => ({ id: `FAQ-${101 + i}`, ...q })), chapters };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ");
const score = (text: string, terms: string[]) => {
  const hay = norm(text);
  return terms.reduce((n, t) => n + (hay.includes(t) ? 1 : 0), 0);
};

/** FAQs and guide chapters matching a query (best first). */
export function searchHelp(
  content: { faqs: AffiliateFaq[]; chapters: GuideChapter[] },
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
