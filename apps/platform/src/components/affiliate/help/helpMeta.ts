import {
  Coins,
  GraduationCap,
  Link2,
  Rocket,
  UserRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { FAQ_CATEGORIES, type FaqCategory } from "@/content/help/affiliateHelp";

/** Affiliate support request categories (the server's list — see HelpService). */
export type TicketCategory =
  "referral-links" | "commissions" | "payouts" | "courses" | "account" | "technical" | "other";
const TICKET_CATEGORY_VALUES: TicketCategory[] = [
  "referral-links",
  "commissions",
  "payouts",
  "courses",
  "account",
  "technical",
  "other",
];

export type HelpView = "home" | "faq" | "guide" | "contact";

export interface HelpPageState {
  view: HelpView;
  q: string;
  category: FaqCategory | null;
  chapter: string | null;
  /** Pre-selected support category (from "Still need help?"). */
  topic: TicketCategory | null;
  /** One of your support requests, open in a drawer. */
  request?: string | null;
}

/** URL search params for a help page state (defaults are left out). */
export function helpSearch(s: Partial<HelpPageState>) {
  return {
    view: s.view && s.view !== "home" ? s.view : undefined,
    q: s.q?.trim() || undefined,
    category: s.category ?? undefined,
    chapter: s.chapter ?? undefined,
    topic: s.topic ?? undefined,
    request: s.request ?? undefined,
  };
}

export const HELP_VIEWS: { key: HelpView; label: string }[] = [
  { key: "home", label: "Help Center" },
  { key: "faq", label: "FAQs" },
  { key: "guide", label: "Affiliate Guide" },
  { key: "contact", label: "Contact Support" },
];

export const CATEGORY_ICON: Record<FaqCategory, LucideIcon> = {
  "getting-started": Rocket,
  "referral-links": Link2,
  commissions: Coins,
  payouts: Wallet,
  courses: GraduationCap,
  account: UserRound,
};

export const CATEGORY_TONE: Record<FaqCategory, string> = {
  "getting-started": "bg-primary-soft text-primary",
  "referral-links": "bg-info-soft text-info",
  commissions: "bg-success-soft text-success",
  payouts: "bg-warning-soft text-warning-foreground",
  courses: "bg-primary-soft text-primary",
  account: "bg-muted text-foreground",
};

/** Support category that fits questions in each FAQ category. */
export const TOPIC_FOR: Record<FaqCategory, TicketCategory> = {
  "getting-started": "other",
  "referral-links": "referral-links",
  commissions: "commissions",
  payouts: "payouts",
  courses: "courses",
  account: "account",
};

export const isFaqCategory = (v: unknown): v is FaqCategory =>
  typeof v === "string" && FAQ_CATEGORIES.some((c) => c.key === v);
export const isTicketCategory = (v: unknown): v is TicketCategory =>
  typeof v === "string" && TICKET_CATEGORY_VALUES.includes(v as TicketCategory);

export const categoryLabel = (c: FaqCategory) =>
  FAQ_CATEGORIES.find((x) => x.key === c)?.label ?? c;
