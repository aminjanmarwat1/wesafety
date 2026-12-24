/**
 * Transactions — a read-only view over the platform's financial records (payments, refunds,
 * commissions, payouts, wallet adjustments and loyalty points) through /api/transactions.
 * Filtering, sorting, pagination, totals and exports all run on the server; who sees what comes
 * from the session (staff by their financial permissions, affiliates / sales agents their own
 * wallet statement, learners their own payments).
 */
import type { DateRangeValue } from "@/lib/dateRange";
import { download, http } from "./client";

// ---------------------------------------------------------------------------
// Staff ledger (Super Admin / Admin / finance staff)
// ---------------------------------------------------------------------------

export type LedgerType =
  | "course_payment"
  | "commission"
  | "payout"
  | "wallet_credit"
  | "wallet_debit"
  | "loyalty_reward"
  | "adjustment"
  | "refund";
export type LedgerStatus =
  "completed" | "pending" | "processing" | "failed" | "reversed" | "cancelled";
export type LedgerDirection = "credit" | "debit";
export type LedgerUserRole = "student" | "affiliate" | "sales_agent";
export type LedgerView = "all" | "course" | "commission" | "wallet";
export type LedgerSortKey = "date" | "amount";
export type TransactionExportFormat = "csv" | "xlsx" | "pdf";

export const LEDGER_TYPES: LedgerType[] = [
  "course_payment",
  "commission",
  "payout",
  "wallet_credit",
  "wallet_debit",
  "loyalty_reward",
  "adjustment",
  "refund",
];
export const LEDGER_STATUSES: LedgerStatus[] = [
  "completed",
  "pending",
  "processing",
  "failed",
  "reversed",
  "cancelled",
];
/** Types each view tab lists (same as the server's TransactionService::VIEWS). */
export const VIEW_TYPES: Record<LedgerView, LedgerType[]> = {
  all: LEDGER_TYPES,
  course: ["course_payment", "refund"],
  commission: ["commission"],
  wallet: ["wallet_credit", "wallet_debit", "payout"],
};

export interface LedgerRef {
  label: string;
  kind:
    | "order"
    | "commission"
    | "payout"
    | "referral"
    | "redemption"
    | "enrollment"
    | "wallet"
    | "student"
    | "affiliate"
    | "sales_agent"
    | "none";
  id: string | null;
}

export interface LedgerTxn {
  /** PMT-… / RFD-… / COM-… / PAY-… / WTX-… / LTX-… */
  id: string;
  type: LedgerType;
  typeLabel: string;
  direction: LedgerDirection;
  status: LedgerStatus;
  /** The source record's own status (e.g. partially_refunded, under_review, available). */
  sourceStatus: string;
  sourceStatusLabel: string;
  amount: number;
  unit: "PKR" | "points";
  currency: "PKR" | null;
  at: string;
  user: { id: string; name: string; role: LedgerUserRole; roleLabel: string; email: string };
  reference: LedgerRef;
  description: string;
}

export interface LedgerDetail extends LedgerTxn {
  sourceId: string;
  fields: { label: string; value: string; mono?: boolean }[];
  events: { at: string; text: string; actor: string }[];
  related: LedgerRef[];
  note: string | null;
}

export interface LedgerListQuery {
  search: string;
  view: LedgerView;
  type: LedgerType | "all";
  status: LedgerStatus | "all";
  role: LedgerUserRole | "all";
  userId: string | "all";
  direction: LedgerDirection | "all";
  date: DateRangeValue;
  sort: LedgerSortKey;
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
}

export interface LedgerStat {
  amount: number;
  count: number;
  last30: number;
}

export interface LedgerListResult {
  items: LedgerTxn[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  /** Completed PKR movements and net points in the filtered results. */
  summary: { count: number; credits: number; debits: number; points: number };
  /** Summary cards; null for a source the signed-in user can't see. */
  stats: {
    payments: LedgerStat | null;
    commissions: LedgerStat | null;
    payouts: LedgerStat | null;
    refunds: LedgerStat | null;
  };
  typeCounts: Partial<Record<LedgerType, number>>;
  users: { id: string; name: string; role: LedgerUserRole }[];
  /** The types this user may see. */
  types: LedgerType[];
  period: { preset: string; from: string | null; to: string | null; label: string; days: number };
  scope: "staff" | "learner";
}

function dateQuery(date: DateRangeValue) {
  return {
    date: date.preset === "all" ? undefined : date.preset,
    from: date.preset === "custom" ? date.from : undefined,
    to: date.preset === "custom" ? date.to : undefined,
  };
}

const opt = <T extends string>(v: T) => (v === "all" ? undefined : v);

function ledgerQuery(q: LedgerListQuery) {
  return {
    search: q.search.trim() || undefined,
    view: opt(q.view),
    type: opt(q.type),
    status: opt(q.status),
    role: opt(q.role),
    user: opt(q.userId),
    direction: opt(q.direction),
    ...dateQuery(q.date),
    sort: q.sort === "date" ? undefined : q.sort,
    dir: q.dir,
  };
}

// ---------------------------------------------------------------------------
// Partner statement (affiliate / sales agent — their own wallet)
// ---------------------------------------------------------------------------

export type PartnerTxnType = "commission" | "payout" | "refund" | "adjustment" | "reward";
export type PartnerTxnStatus = "completed" | "pending" | "processing" | "rejected";

export const PARTNER_TXN_TYPES: PartnerTxnType[] = [
  "commission",
  "payout",
  "refund",
  "adjustment",
  "reward",
];
export const PARTNER_TXN_STATUSES: PartnerTxnStatus[] = [
  "completed",
  "pending",
  "processing",
  "rejected",
];

export interface PartnerTxn {
  /** WTX-… for a wallet entry, COM-… for a commission still in validation. */
  id: string;
  type: PartnerTxnType;
  description: string;
  detail: string | null;
  /** Signed: credits positive, payouts and deductions negative. */
  amount: number;
  /** Wallet balance after this entry; null while it isn't in the balance yet. */
  balance: number | null;
  previousBalance: number | null;
  status: PartnerTxnStatus;
  date: string;
  commissionId: string | null;
  /** The order (ORD-…), payout (PAY-…) or wallet entry it relates to. */
  reference: string | null;
  /** The commission or payout it belongs to (for links). */
  ref: string | null;
  refKind: "commission" | "payout" | null;
}

export interface PartnerTxnDetail extends PartnerTxn {
  newBalance: number | null;
  note: string;
  context: { label: string; value: string }[];
}

export interface PartnerLedgerQuery {
  q: string;
  type: PartnerTxnType | "all";
  /** "reversed" is accepted (the sales portal offers it) and simply matches nothing. */
  status: PartnerTxnStatus | "reversed" | "all";
  date: DateRangeValue;
  page: number;
  pageSize: number;
}

/** The affiliate portal's filters (its status list has no "reversed"). */
export type AffiliateLedgerQuery = Omit<PartnerLedgerQuery, "status"> & {
  status: PartnerTxnStatus | "all";
};

export interface PartnerLedgerResult {
  items: PartnerTxn[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  summary: {
    count: number;
    /** Credited to the balance (matching the filters). */
    moneyIn: number;
    /** Taken from the balance (matching the filters). */
    moneyOut: number;
    /** Commissions still in validation — not in the balance yet. */
    pending: number;
  };
  balance: number;
  /** Entries in the whole statement, before filters. */
  all: number;
}

function partnerQuery(q: PartnerLedgerQuery) {
  return {
    search: q.q.trim() || undefined,
    type: opt(q.type),
    status: opt(q.status),
    ...dateQuery(q.date),
  };
}

const enc = encodeURIComponent;

export const transactionsApi = {
  list: (q: LedgerListQuery) =>
    http.get<LedgerListResult>("/api/transactions", {
      ...ledgerQuery(q),
      page: q.page,
      pageSize: q.pageSize,
    }),
  get: (id: string) => http.get<LedgerDetail>(`/api/transactions/${enc(id)}`),
  /** Downloads every row the filters match (same scope as the screen). Returns the file name. */
  export: (q: LedgerListQuery, format: TransactionExportFormat) =>
    download("/api/transactions/export", { ...ledgerQuery(q), format }),

  partnerList: (q: PartnerLedgerQuery) =>
    http.get<PartnerLedgerResult>("/api/transactions", {
      ...partnerQuery(q),
      page: q.page,
      pageSize: q.pageSize,
    }),
  partnerGet: (id: string) => http.get<PartnerTxnDetail>(`/api/transactions/${enc(id)}`),
  partnerExport: (q: PartnerLedgerQuery, format: TransactionExportFormat) =>
    download("/api/transactions/export", { ...partnerQuery(q), format }),
};
