import type {
  LedgerRef,
  LedgerStatus,
  LedgerType,
  LedgerUserRole,
  LedgerView,
} from "@/api/transactions";

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

export const TXN_PAGE_SIZES = [25, 50, 100] as const;

export const TYPE_META: Record<LedgerType, { label: string; hint: string }> = {
  course_payment: { label: "Course Payment", hint: "A student paying for a course" },
  commission: { label: "Commission", hint: "Earned by an affiliate or sales agent on a sale" },
  payout: { label: "Payout", hint: "Money sent from a partner's wallet" },
  wallet_credit: { label: "Wallet Credit", hint: "A manual credit added to a partner wallet" },
  wallet_debit: { label: "Wallet Debit", hint: "A manual debit taken from a partner wallet" },
  loyalty_reward: {
    label: "Loyalty Reward",
    hint: "Points earned, redeemed or expired — not money",
  },
  adjustment: { label: "Adjustment", hint: "A manual correction to a learner's loyalty points" },
  refund: { label: "Refund", hint: "Money returned to a student" },
};

export const STATUS_META: Record<LedgerStatus, { label: string; tone: Tone }> = {
  completed: { label: "Completed", tone: "success" },
  pending: { label: "Pending", tone: "warning" },
  processing: { label: "Processing", tone: "info" },
  failed: { label: "Failed", tone: "danger" },
  reversed: { label: "Reversed", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export const ROLE_LABEL: Record<LedgerUserRole, string> = {
  student: "Student",
  affiliate: "Affiliate",
  sales_agent: "Sales agent",
};

export const VIEW_META: Record<LedgerView, { title: string; description: string }> = {
  all: {
    title: "Transactions",
    description:
      "Every payment, commission, payout, wallet adjustment and loyalty entry in one ledger.",
  },
  course: {
    title: "Course payments",
    description: "What students paid for courses, and any refunds.",
  },
  commission: {
    title: "Commission transactions",
    description: "Commissions credited to affiliates and sales agents on paid orders.",
  },
  wallet: {
    title: "Wallet transactions",
    description: "Payouts and manual credits and debits on partner wallets.",
  },
};

/** "+PKR 1,200" / "−480 pts" — sign from the user's side. */
export function formatLedgerAmount(
  amount: number,
  unit: "PKR" | "points",
  direction: "credit" | "debit",
  signed = true,
) {
  const sign = signed ? (direction === "credit" ? "+" : "−") : "";
  return unit === "PKR"
    ? `${sign}PKR ${amount.toLocaleString("en-US")}`
    : `${sign}${amount.toLocaleString("en-US")} pts`;
}

export const dateTime = (v: string) =>
  new Date(v).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export function userRef(user: { id: string; name: string; role: LedgerUserRole }): LedgerRef {
  return { label: user.name, kind: user.role, id: user.id || null };
}
