import {
  Award,
  BarChart3,
  Coins,
  GraduationCap,
  Megaphone,
  Rocket,
  ShieldCheck,
  ShoppingCart,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { SupportStatus } from "@/api/help";
import { HELP_CATEGORIES, type HelpCategory } from "@/content/help/adminHelp";

export { POPULAR_SEARCHES } from "@/content/help/adminHelp";

export type HelpView = "home" | "faq" | "docs" | "contact";

export interface HelpPageState {
  view: HelpView;
  q: string;
  category: HelpCategory | null;
  article: string | null;
  /** Article the support request is about (from "Still need help?"). */
  about: string | null;
}

/** URL search params for a help page state (defaults are left out). */
export function helpSearch(s: Partial<HelpPageState>) {
  return {
    view: s.view && s.view !== "home" ? s.view : undefined,
    q: s.q?.trim() || undefined,
    category: s.category ?? undefined,
    article: s.article ?? undefined,
    about: s.about ?? undefined,
  };
}

export const HELP_VIEWS: { key: HelpView; label: string }[] = [
  { key: "home", label: "Help Center" },
  { key: "faq", label: "FAQ" },
  { key: "docs", label: "Documentation" },
  { key: "contact", label: "Contact Support" },
];

export const CATEGORY_ICON: Record<HelpCategory, LucideIcon> = {
  "getting-started": Rocket,
  students: GraduationCap,
  orders: ShoppingCart,
  partners: Megaphone,
  commissions: Coins,
  wallets: Wallet,
  loyalty: Award,
  reports: BarChart3,
  account: ShieldCheck,
};

/** Soft background + text colour per category (design tokens only). */
export const CATEGORY_TONE: Record<HelpCategory, string> = {
  "getting-started": "bg-primary-soft text-primary",
  students: "bg-info-soft text-info",
  orders: "bg-warning-soft text-warning-foreground",
  partners: "bg-success-soft text-success",
  commissions: "bg-primary-soft text-primary",
  wallets: "bg-info-soft text-info",
  loyalty: "bg-warning-soft text-warning-foreground",
  reports: "bg-success-soft text-success",
  account: "bg-muted text-foreground",
};

export const isHelpCategory = (v: unknown): v is HelpCategory =>
  typeof v === "string" && HELP_CATEGORIES.some((c) => c.key === v);

export const categoryLabel = (c: HelpCategory) =>
  HELP_CATEGORIES.find((x) => x.key === c)?.label ?? c;

export const TICKET_STATUS: Record<
  SupportStatus,
  { label: string; tone: "success" | "warning" | "info" | "neutral" }
> = {
  open: { label: "Open", tone: "info" },
  in_progress: { label: "In progress", tone: "warning" },
  waiting: { label: "Waiting for you", tone: "warning" },
  resolved: { label: "Resolved", tone: "success" },
};

export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const fileExt = (name: string) => {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
};
