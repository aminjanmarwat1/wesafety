/**
 * Wallets (/api/wallet*, /api/affiliates/me/wallet*, /api/wallets*). One wallet per affiliate;
 * balances only change through commission events and Super Admin adjustments, all computed by
 * the backend — React never sends a balance, a total or a transaction id.
 *
 *   commission pending   → pending
 *   commission available → commission_available credit (once)
 *   refund / void        → commission_reversal debit
 *   restored             → commission_reinstatement credit
 *   Super Admin          → manual_adjustment (reason + notes)
 *   payout request      → payout debit (available → reserved)
 *   rejected / cancelled / failed payout → payout_reversal credit (reserved → available)
 *   paid payout         → reserved → lifetimePaid (payout ledger, no wallet row)
 */

import { http } from "./client";

export type WalletStatus = "active" | "on_hold" | "closed";
export type WalletTxnType =
  | "commission_available"
  | "commission_reversal"
  | "commission_reinstatement"
  | "manual_adjustment"
  | "payout"
  | "payout_reversal";
export type WalletTxnDirection = "credit" | "debit";

export interface ApiWallet {
  /** WAL-00012 */
  id: string;
  currency: string;
  status: WalletStatus;
  statusLabel: string;
  /** Staff also get the email. */
  affiliate: { id: string; name: string; code: string; status: string; email?: string };
  /** Validated money the affiliate holds. */
  available: number;
  /** Commissions still in their validation period. */
  pending: number;
  lifetimeEarned: number;
  /** Reversals − reinstatements. */
  lifetimeReversed: number;
  /** In open payout requests (left available, not paid yet). */
  reserved: number;
  /** Paid out to the affiliate's bank / mobile wallet. */
  lifetimePaid: number;
  /** A reversal larger than the available balance; recovered from the next credits. */
  amountOwed: number;
  /** available + reserved − amountOwed */
  net: number;
  lastTransaction: {
    id: string;
    type: WalletTxnType;
    typeLabel: string;
    direction: WalletTxnDirection;
    amount: number;
    description: string;
    at: string | null;
  } | null;
  createdAt: string | null;
  updatedAt: string | null;
  /** Staff only. */
  statusReason?: string | null;
  statusChangedAt?: string | null;
  statusChangedBy?: string | null;
}

export interface ApiWalletTxn {
  /** WTX-000123 */
  id: string;
  type: WalletTxnType;
  typeLabel: string;
  direction: WalletTxnDirection;
  amount: number;
  currency: string;
  balanceBefore: number;
  balanceAfter: number;
  owedBefore: number;
  owedAfter: number;
  description: string;
  /** Manual adjustments: the reason shown on the statement. */
  reason: string | null;
  status: "pending" | "completed" | "failed";
  commission: { id: string; order: string | null } | null;
  payout?: { id: string } | null;
  createdAt: string | null;
  /** Staff only. */
  wallet?: { id: string; affiliate: { id: string; name: string; code: string } };
  reference?: string;
  notes?: string | null;
  createdBy?: string | null;
}

export type WalletTxnCounts = Record<WalletTxnType | "all", number>;

export interface WalletPendingItem {
  commission: string;
  order: string;
  course: string | null;
  amount: number;
  earnedAt: string | null;
  releasesAt: string | null;
}

export interface WalletDetail {
  wallet: ApiWallet;
  counts: WalletTxnCounts;
  ledger: { transactions: number; credits: number; debits: number };
  pendingItems: WalletPendingItem[];
  /** Affiliate: daily, last 90 days. Staff: month-end, last 12 months. */
  series: { label: string; balance: number; pending: number }[];
  validationDays: number;
  /** Staff only. */
  can?: { adjust: boolean; manage: boolean };
  adjustment?: { reasons: Record<WalletTxnDirection, string[]>; max: number } | null;
  reconciliation?: WalletReconciliation;
}

export interface WalletReconciliation {
  wallet: string;
  ok: boolean;
  issues: string[];
  ledger: Record<string, number>;
}

export interface WalletTotals {
  wallets: number;
  active: number;
  onHold: number;
  closed: number;
  available: number;
  pending: number;
  reserved: number;
  owed: number;
  earned: number;
  reversed: number;
  paid: number;
  withAvailable: number;
  withPending: number;
  withOwed: number;
  currency: string;
}

export interface Pagination {
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
}

export interface WalletList {
  items: ApiWallet[];
  pagination: Pagination;
  totals: WalletTotals;
  can: { adjust: boolean; manage: boolean };
  adjustment: { reasons: Record<WalletTxnDirection, string[]>; max: number } | null;
}

export interface WalletStats {
  totals: WalletTotals;
  cashflow: { month: string; label: string; credits: number; debits: number }[];
  ledger: { transactions: number; credits: number; debits: number; adjustments: number };
  topBalances: ApiWallet[];
  recent: ApiWalletTxn[];
}

export interface WalletTxnList {
  items: ApiWalletTxn[];
  pagination: Pagination;
  sums: { credits: number; debits: number };
  counts: WalletTxnCounts;
}

export type WalletBalanceFilter = "high" | "medium" | "low" | "zero" | "pending" | "owed";
export type WalletSort =
  "available" | "pending" | "earned" | "reversed" | "owed" | "last" | "updated" | "name";

export interface WalletListParams {
  search?: string | undefined;
  /** AFF-0001 or partner code. */
  affiliate?: string | undefined;
  status?: WalletStatus | undefined;
  currency?: string | undefined;
  balance?: WalletBalanceFilter | undefined;
  /** Last transaction between (business days, YYYY-MM-DD). */
  date_from?: string | undefined;
  date_to?: string | undefined;
  sort?: WalletSort | undefined;
  direction?: "asc" | "desc" | undefined;
  page?: number | undefined;
  per_page?: number | undefined;
}

export interface WalletTxnParams {
  search?: string | undefined;
  /** Staff only: AFF-0001 or partner code. */
  affiliate?: string | undefined;
  /** Staff only, all-wallets ledger: one wallet (WAL-00012). */
  wallet?: string | undefined;
  type?: WalletTxnType | undefined;
  flow?: WalletTxnDirection | undefined;
  date_from?: string | undefined;
  date_to?: string | undefined;
  sort?: "date" | "amount" | undefined;
  direction?: "asc" | "desc" | undefined;
  page?: number | undefined;
  per_page?: number | undefined;
}

export interface AdjustmentInput {
  direction: WalletTxnDirection;
  /** PKR, up to 2 decimals — the backend validates and computes everything else. */
  amount: string;
  reason: string;
  notes: string;
  /** One per dialog: a double-submit returns the first transaction instead of posting twice. */
  idempotencyKey: string;
}

export interface AdjustmentResult {
  transaction: ApiWalletTxn;
  wallet: ApiWallet;
  duplicate: boolean;
}

const clean = (params: object) => {
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "" && value !== null) query[key] = String(value);
  }
  return query;
};
const path = (id: string) => `/api/wallets/${encodeURIComponent(id)}`;

export const walletApi = {
  // The signed-in affiliate's own wallet (ownership is enforced by the API).
  mine: () => http.get<WalletDetail>("/api/affiliates/me/wallet"),
  mineTransactions: (params: Omit<WalletTxnParams, "affiliate"> = {}) =>
    http.get<WalletTxnList>("/api/affiliates/me/wallet/transactions", clean(params)),

  // Staff (wallets.view).
  list: (params: WalletListParams = {}) => http.get<WalletList>("/api/wallets", clean(params)),
  stats: () => http.get<WalletStats>("/api/wallets/stats"),
  transactions: (params: WalletTxnParams = {}) =>
    http.get<WalletTxnList>("/api/wallets/transactions", clean(params)),
  get: (id: string) => http.get<WalletDetail>(path(id)),
  walletTransactions: (id: string, params: WalletTxnParams = {}) =>
    http.get<WalletTxnList>(`${path(id)}/transactions`, clean(params)),
  reconciliation: () =>
    http.get<{ wallets: number; ok: number; mismatched: number; results: WalletReconciliation[] }>(
      "/api/wallets/reconciliation",
    ),
  /** Super Admin (wallets.adjust). */
  adjust: (id: string, input: AdjustmentInput) =>
    http.post<AdjustmentResult>(`${path(id)}/adjustments`, input),
  /** Hold / release (wallets.edit). A hold blocks future payouts, not credits. */
  setStatus: (id: string, status: "on_hold" | "active", reason: string) =>
    http.post<WalletDetail>(`${path(id)}/status`, { status, reason }),
};

/** Every page of a staff ledger query (for CSV export), up to `limit` rows. */
export async function allWalletTransactions(
  fetchPage: (page: number) => Promise<WalletTxnList>,
  limit = 5000,
): Promise<ApiWalletTxn[]> {
  const rows: ApiWalletTxn[] = [];
  for (let page = 1; rows.length < limit; page++) {
    const r = await fetchPage(page);
    rows.push(...r.items);
    if (page >= r.pagination.totalPages) break;
  }
  return rows.slice(0, limit);
}

export const WALLET_TXN_TYPES: WalletTxnType[] = [
  "commission_available",
  "commission_reversal",
  "commission_reinstatement",
  "manual_adjustment",
  "payout",
  "payout_reversal",
];
