/**
 * Learner Help content: static FAQs about the learner portal, matching how it actually works
 * (courses are taken in the external LMS, payments and refunds are recorded by TST, referrals
 * don't earn learners points). Figures come from the server's settings (`HelpFacts`). No promised
 * response or processing times.
 */
import type { HelpFacts } from "@/api/help";

export type HelpCategoryId =
  | "getting-started"
  | "courses"
  | "enrollments"
  | "payments"
  | "certificates"
  | "referrals"
  | "rewards"
  | "account";

export const HELP_CATEGORIES: { id: HelpCategoryId; title: string; description: string }[] = [
  {
    id: "getting-started",
    title: "Getting Started",
    description: "Your dashboard and first steps",
  },
  {
    id: "courses",
    title: "Courses & Learning",
    description: "Starting a course and online access",
  },
  { id: "enrollments", title: "Enrollments", description: "Status, pending and cancellations" },
  { id: "payments", title: "Payments", description: "Payments, orders and refunds" },
  { id: "certificates", title: "Certificates", description: "When certificates are issued" },
  { id: "referrals", title: "Referrals", description: "How you joined and partner referrals" },
  { id: "rewards", title: "Rewards", description: "Earning and redeeming points" },
  { id: "account", title: "Account", description: "Profile, password and notifications" },
];

export type HelpLinkTo =
  | "/student/dashboard"
  | "/student/courses"
  | "/student/enrollments"
  | "/student/certificates"
  | "/student/orders"
  | "/student/payments"
  | "/student/referrals"
  | "/student/loyalty"
  | "/student/profile"
  | "/student/settings";

export interface HelpFaq {
  id: string;
  category: HelpCategoryId;
  question: string;
  answer: string[];
  link?: { label: string; to: HelpLinkTo };
}

/** The questions shown before you search or pick a category. */
export const POPULAR_FAQS = ["gs-1", "c-1", "e-1", "p-1", "rw-1"];

export function buildStudentFaqs(f: HelpFacts): HelpFaq[] {
  const expiry = f.loyaltyExpiryMonths ? `${f.loyaltyExpiryMonths} months` : "a period";
  return [
    // Getting started
    {
      id: "gs-1",
      category: "getting-started",
      question: "How do I start my course?",
      answer: [
        "Open My Courses and choose the course. When your online access is ready, select Start Course — the course opens in TST's online learning platform (LMS) in a new tab.",
        "Your lessons, progress and assessments are all in the LMS.",
      ],
      link: { label: "Go to My Courses", to: "/student/courses" },
    },
    {
      id: "gs-2",
      category: "getting-started",
      question: "What does my dashboard show?",
      answer: [
        "Your courses and which ones are ready to start, a summary of your enrollments, certificates and loyalty points, and your recent activity.",
      ],
      link: { label: "Open dashboard", to: "/student/dashboard" },
    },
    {
      id: "gs-3",
      category: "getting-started",
      question: "Which browsers can I use?",
      answer: [
        "The learner portal works in current versions of Chrome, Edge, Firefox and Safari, on computers, tablets and phones.",
      ],
    },
    // Courses & learning
    {
      id: "c-1",
      category: "courses",
      question: "Why can't I start my course yet?",
      answer: [
        "Start Course appears once your enrollment is active (your payment is confirmed) and your online learning access has been set up.",
        "If the course page says your access is being set up, there's nothing you need to do — it's usually ready shortly. If it stays that way, send us a request.",
      ],
      link: { label: "View my courses", to: "/student/courses" },
    },
    {
      id: "c-2",
      category: "courses",
      question: "Where is my progress?",
      answer: [
        "Lessons, progress and assessments are tracked in the online learning platform (LMS) — open the course with Start Course to see them.",
      ],
    },
    {
      id: "c-3",
      category: "courses",
      question: "What does the course outline show?",
      answer: [
        "The course page lists the course's modules so you know what's covered. The learning material itself is in the LMS.",
      ],
    },
    // Enrollments
    {
      id: "e-1",
      category: "enrollments",
      question: "How can I check my enrollment?",
      answer: [
        "Open Enrollments to see every course you're enrolled in, with its status (Pending, Active, Completed, Suspended or Cancelled) and dates.",
      ],
      link: { label: "View enrollments", to: "/student/enrollments" },
    },
    {
      id: "e-2",
      category: "enrollments",
      question: "Why is my enrollment pending?",
      answer: [
        "An enrollment stays pending until TST confirms your payment. It becomes active automatically once the payment is confirmed.",
      ],
    },
    {
      id: "e-3",
      category: "enrollments",
      question: "Can I cancel an enrollment?",
      answer: [
        "Send us a request with your enrollment number and we'll look at it with you, including whether a refund applies.",
      ],
    },
    // Payments
    {
      id: "p-1",
      category: "payments",
      question: "Where can I see my payments?",
      answer: [
        "Payments lists every payment and refund on your orders. Orders shows each order with its items and status.",
      ],
      link: { label: "View payments", to: "/student/payments" },
    },
    {
      id: "p-2",
      category: "payments",
      question: "My payment isn't showing — what should I do?",
      answer: [
        "Payments appear once TST has recorded and confirmed them. If you've paid and it still isn't showing, send us a request with your order number and the payment reference.",
      ],
      link: { label: "Go to Orders", to: "/student/orders" },
    },
    {
      id: "p-3",
      category: "payments",
      question: "How do refunds work?",
      answer: [
        "Refunds are made by TST against your order. Once recorded, the refund shows on the order and in Payments.",
      ],
    },
    // Certificates
    {
      id: "ce-1",
      category: "certificates",
      question: "When do I get my certificate?",
      answer: [
        "For courses that include one, your certificate is issued after TST marks your course as completed. Issued certificates appear on Certificates.",
      ],
      link: { label: "Go to Certificates", to: "/student/certificates" },
    },
    {
      id: "ce-2",
      category: "certificates",
      question: "My name is wrong on my certificate",
      answer: [
        "Your certificate uses the name on your account. Send us a request with the correct spelling and we'll update your account.",
      ],
    },
    // Referrals
    {
      id: "r-1",
      category: "referrals",
      question: "Do learners get a referral link?",
      answer: [
        "No. TST's referral programme runs through approved affiliate partners, so learner accounts don't have referral links or codes. To refer people and earn commission, apply to become a partner from the Referrals page (with an email address that isn't your learner sign-in).",
      ],
      link: { label: "Open Referrals", to: "/student/referrals" },
    },
    {
      id: "r-2",
      category: "referrals",
      question: "Do I earn points for referring friends?",
      answer: [
        "No. Referrals don't earn loyalty points or discounts. If you joined through a partner's link or code, the Referrals page shows which partner referred you.",
      ],
    },
    // Rewards
    {
      id: "rw-1",
      category: "rewards",
      question: "How do I earn loyalty points?",
      answer: [
        "You earn points from TST's earning rules — for example on paid orders and completed courses. Loyalty & Rewards shows your balance and how you earned each point. Referrals don't earn points.",
      ],
      link: { label: "View my points", to: "/student/loyalty" },
    },
    {
      id: "rw-2",
      category: "rewards",
      question: "How do I redeem a reward?",
      answer: [
        "On Loyalty & Rewards, choose a reward you have enough points for and select Redeem. Some rewards are approved straight away; others are reviewed by TST first. Rejected redemptions give your points back.",
      ],
    },
    {
      id: "rw-3",
      category: "rewards",
      question: "Do my points expire?",
      answer: [`Points expire after ${expiry} without any loyalty activity on your account.`],
    },
    // Account
    {
      id: "a-1",
      category: "account",
      question: "How do I update my profile?",
      answer: [
        "Open Profile and select Edit Profile to change your contact details and photo. To change your name or sign-in email, send us a request.",
      ],
      link: { label: "Open profile", to: "/student/profile" },
    },
    {
      id: "a-2",
      category: "account",
      question: "How do I change my password or sign out of other devices?",
      answer: [
        "Go to Settings → Security to change your password, and to see where you're signed in and sign out of other devices.",
      ],
      link: { label: "Open settings", to: "/student/settings" },
    },
    {
      id: "a-3",
      category: "account",
      question: "How do I stop some notifications?",
      answer: [
        "Go to Settings → Notifications and switch off the types you don't want, such as order or reward notifications.",
      ],
    },
  ];
}
