import {
  Coins,
  Rocket,
  ShoppingCart,
  Target,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { FAQ_CATEGORIES, type FaqCategory } from "@/content/help/salesHelp";

/** Sales agent support request categories (the server's list — see HelpService). */
export type TicketCategory =
  "leads" | "customers" | "orders" | "commissions" | "targets" | "payouts" | "technical" | "other";
const TICKET_CATEGORY_VALUES: TicketCategory[] = [
  "leads",
  "customers",
  "orders",
  "commissions",
  "targets",
  "payouts",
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
  { key: "guide", label: "Sales Guide" },
  { key: "contact", label: "Contact Support" },
];

export const CATEGORY_ICON: Record<FaqCategory, LucideIcon> = {
  "getting-started": Rocket,
  leads: UserPlus,
  customers: Users,
  orders: ShoppingCart,
  commissions: Coins,
  targets: Target,
  payouts: Wallet,
};

export const CATEGORY_TONE: Record<FaqCategory, string> = {
  "getting-started": "bg-primary-soft text-primary",
  leads: "bg-info-soft text-info",
  customers: "bg-primary-soft text-primary",
  orders: "bg-muted text-foreground",
  commissions: "bg-success-soft text-success",
  targets: "bg-warning-soft text-warning-foreground",
  payouts: "bg-success-soft text-success",
};

/** Support category that fits questions in each FAQ category. */
export const TOPIC_FOR: Record<FaqCategory, TicketCategory> = {
  "getting-started": "other",
  leads: "leads",
  customers: "customers",
  orders: "orders",
  commissions: "commissions",
  targets: "targets",
  payouts: "payouts",
};

export const isFaqCategory = (v: unknown): v is FaqCategory =>
  typeof v === "string" && FAQ_CATEGORIES.some((c) => c.key === v);
export const isTicketCategory = (v: unknown): v is TicketCategory =>
  typeof v === "string" && TICKET_CATEGORY_VALUES.includes(v as TicketCategory);

export const categoryLabel = (c: FaqCategory) =>
  FAQ_CATEGORIES.find((x) => x.key === c)?.label ?? c;
