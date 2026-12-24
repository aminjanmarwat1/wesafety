import {
  BadgeCheck,
  Ban,
  Banknote,
  Clock,
  Megaphone,
  Rocket,
  ShieldCheck,
  Undo2,
  UserCheck,
  UserPlus,
  Wallet,
} from "lucide-react";
import type { AppNotification } from "@/api/notifications";

export type NotificationKind =
  | "referral_converted"
  | "referral_signed_up"
  | "commission_pending"
  | "commission_available"
  | "commission_approved"
  | "commission_reversed"
  | "payout_update"
  | "payout_completed"
  | "payout_rejected"
  | "wallet_update"
  | "account"
  | "security"
  | "new_campaign"
  | "announcement";
export type NotificationCategory = "commissions" | "referrals" | "payouts" | "system";
export type NotificationTab = "all" | "unread" | NotificationCategory;

/** Where a notification leads in the portal. */
export type NotificationTarget =
  | { page: "referral"; id: string }
  | { page: "commission"; id: string }
  | { page: "payout"; id: string }
  | { page: "campaign"; id: string }
  | { page: "campaigns" | "wallet" | "payouts" }
  | { page: "url"; url: string; label: string };

export interface AffiliateNotification {
  id: string;
  kind: NotificationKind;
  category: NotificationCategory;
  title: string;
  description: string;
  at: string;
  read: boolean;
  important: boolean;
  target: NotificationTarget | null;
}

export interface NotificationsQuery {
  tab: NotificationTab;
  page: number;
  pageSize: number;
}

export interface NotificationsPage {
  rows: AffiliateNotification[];
  total: number;
  /** Notifications in each tab, and how many of them are unread. */
  counts: Record<NotificationTab, number>;
  unread: Record<NotificationTab, number>;
}

function kindOf(type: string): NotificationKind {
  if (type === "referral.converted") return "referral_converted";
  if (type === "referral.signed_up") return "referral_signed_up";
  if (type === "commission.created") return "commission_pending";
  if (type === "commission.available") return "commission_available";
  if (type.startsWith("commission.")) return "commission_reversed";
  if (type === "payout.completed") return "payout_completed";
  if (type === "payout.rejected" || type === "payout.failed" || type === "payout.cancelled")
    return "payout_rejected";
  if (type.startsWith("payout.")) return "payout_update";
  if (type.startsWith("wallet.")) return "wallet_update";
  if (type.startsWith("security.")) return "security";
  if (type.startsWith("affiliate.")) return "account";
  return "announcement";
}

/** A real notification in the affiliate portal's shape. */
export function toAffiliateNotification(n: AppNotification): AffiliateNotification {
  const target: NotificationTarget | null =
    n.actionUrl === "/affiliate/payouts"
      ? { page: "payouts" }
      : n.actionUrl === "/affiliate/wallet"
        ? { page: "wallet" }
        : n.actionUrl
          ? {
              page: "url",
              url: n.actionUrl,
              label: n.actionUrl.includes("commission")
                ? "View commissions"
                : n.actionUrl.includes("referral")
                  ? "View referrals"
                  : "Open",
            }
          : null;
  return {
    id: n.id,
    kind: kindOf(n.type),
    category: (["commissions", "referrals", "payouts", "system"].includes(n.category)
      ? n.category
      : "system") as NotificationCategory,
    title: n.title,
    description: n.message,
    at: n.createdAt,
    read: n.isRead,
    important: n.priority === "high" || n.severity === "error",
    target,
  };
}

export const NOTIFICATION_KIND: Record<
  NotificationKind,
  { label: string; icon: typeof Wallet; tone: string }
> = {
  referral_converted: {
    label: "Referral Converted",
    icon: UserCheck,
    tone: "bg-info-soft text-info",
  },
  referral_signed_up: { label: "New Referral", icon: UserPlus, tone: "bg-info-soft text-info" },
  commission_pending: {
    label: "Commission Pending",
    icon: Clock,
    tone: "bg-muted text-foreground",
  },
  commission_reversed: {
    label: "Commission Reversed",
    icon: Undo2,
    tone: "bg-warning-soft text-warning-foreground",
  },
  payout_update: { label: "Payout Update", icon: Banknote, tone: "bg-info-soft text-info" },
  wallet_update: { label: "Wallet", icon: Wallet, tone: "bg-primary-soft text-primary" },
  account: { label: "Account", icon: BadgeCheck, tone: "bg-success-soft text-success" },
  security: { label: "Security", icon: ShieldCheck, tone: "bg-muted text-foreground" },
  commission_approved: {
    label: "Commission Approved",
    icon: BadgeCheck,
    tone: "bg-success-soft text-success",
  },
  commission_available: {
    label: "Commission Available",
    icon: Wallet,
    tone: "bg-primary-soft text-primary",
  },
  payout_completed: {
    label: "Payout Completed",
    icon: Banknote,
    tone: "bg-success-soft text-success",
  },
  payout_rejected: {
    label: "Payout Rejected",
    icon: Ban,
    tone: "bg-destructive-soft text-destructive",
  },
  new_campaign: {
    label: "New Campaign",
    icon: Rocket,
    tone: "bg-warning-soft text-warning-foreground",
  },
  announcement: {
    label: "Announcement",
    icon: Megaphone,
    tone: "bg-muted text-foreground",
  },
};

export const NOTIFICATION_TABS: { value: NotificationTab; label: string }[] = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "commissions", label: "Commissions" },
  { value: "referrals", label: "Referrals" },
  { value: "payouts", label: "Payouts" },
  { value: "system", label: "System" },
];

export const CATEGORY_LABEL: Record<NotificationCategory, string> = {
  commissions: "Commissions",
  referrals: "Referrals",
  payouts: "Payouts",
  system: "System",
};

const DAY = 86_400_000;
const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** "Just now", "12 min ago", "3 h ago", "Yesterday, 17:00", "12 Sept 2026, 10:00". */
export function timeAgo(iso: string) {
  const at = new Date(iso).getTime();
  const diff = Date.now() - at;
  const time = new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (diff < 60_000) return "Just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} min ago`;
  if (at >= startOfToday()) return `${Math.floor(diff / 3_600_000)} h ago`;
  if (at >= startOfToday() - DAY) return `Yesterday, ${time}`;
  return `${new Date(at).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}, ${time}`;
}

/** Heading a notification is listed under. */
export function dateGroup(iso: string) {
  const at = new Date(iso).getTime();
  const today = startOfToday();
  if (at >= today) return "Today";
  if (at >= today - DAY) return "Yesterday";
  if (at >= today - 6 * DAY) return "Earlier this week";
  return "Older";
}
