import type {
  WalletBalanceFilter,
  WalletSort,
  WalletStatus,
  WalletTxnDirection,
  WalletTxnParams,
  WalletTxnType,
} from "@/api/wallet";
import { formatCurrency } from "@/lib/format";

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

export const WALLET_PAGE_SIZES = [10, 25, 50] as const;

export const WALLET_STATUS_META: Record<WalletStatus, { label: string; tone: Tone }> = {
  active: { label: "Active", tone: "success" },
  on_hold: { label: "On hold", tone: "warning" },
  closed: { label: "Closed", tone: "neutral" },
};

/** Labels for the two kinds of partner wallet. */
export const ROLE_LABEL: Record<"affiliate" | "sales_agent", string> = {
  affiliate: "Affiliate",
  sales_agent: "Sales agent",
};

export const TXN_TYPE_LABEL: Record<WalletTxnType, string> = {
  commission_available: "Commission",
  commission_reversal: "Reversal",
  commission_reinstatement: "Reinstated",
  manual_adjustment: "Adjustment",
  payout: "Payout",
  payout_reversal: "Payout reversal",
};

export type TxnFilter =
  | "all"
  | WalletTxnDirection
  | "commission_available"
  | "commission_reversal"
  | "commission_reinstatement"
  | "manual_adjustment";

export const TXN_FILTERS: { id: TxnFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "credit", label: "Credit" },
  { id: "debit", label: "Debit" },
  { id: "commission_available", label: "Commission" },
  { id: "commission_reversal", label: "Reversal" },
  { id: "commission_reinstatement", label: "Reinstated" },
  { id: "manual_adjustment", label: "Adjustment" },
];

/** A type/direction chip → API filters. */
export function txnFilterParams(filter: TxnFilter): Pick<WalletTxnParams, "type" | "flow"> {
  if (filter === "all") return {};
  if (filter === "credit" || filter === "debit") return { flow: filter };
  return { type: filter };
}

export type DatePreset = "all" | "30d" | "90d" | "12m";

export const DATE_PRESETS: { id: DatePreset; label: string }[] = [
  { id: "all", label: "All time" },
  { id: "30d", label: "Last 30 days" },
  { id: "90d", label: "Last 90 days" },
  { id: "12m", label: "Last 12 months" },
];

export const BALANCE_FILTERS: { id: WalletBalanceFilter | "all"; label: string }[] = [
  { id: "all", label: "Any balance" },
  { id: "high", label: "PKR 100k+" },
  { id: "medium", label: "PKR 25k–100k" },
  { id: "low", label: "Under PKR 25k" },
  { id: "zero", label: "Zero" },
  { id: "pending", label: "Has pending" },
  { id: "owed", label: "Owes a reversal" },
];

export const HOLD_REASONS = [
  "Investigating suspicious activity",
  "Payout details need verifying",
  "Pending dispute or chargeback",
  "Requested by the account holder",
  "Other",
];

/** Wallet balances view (URL state). */
export interface WalletListState {
  search: string;
  status: WalletStatus | "all";
  balance: WalletBalanceFilter | "all";
  sort: WalletSort;
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
}

/** Wallet transactions view (URL state). */
export interface TxnListState {
  search: string;
  type: TxnFilter;
  date: DatePreset;
  sort: "date" | "amount";
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
}

/** PKR with paisa only when there are any (ledger amounts are exact to 2 decimals). */
export function money(n: number) {
  return formatCurrency(n, { decimals: Math.round(Math.abs(n) * 100) % 100 !== 0 });
}

/** Signed, formatted PKR amount for a ledger row. */
export function signed(direction: WalletTxnDirection, amount: number) {
  return `${direction === "credit" ? "+" : "−"}${money(amount)}`;
}
