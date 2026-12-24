/**
 * Payouts (/api/payouts*, /api/affiliates/me/payouts*). An affiliate's available wallet money is
 * reserved by a request and then paid out or released back — all computed by the backend. React
 * never sends a balance, a wallet id or a total; an affiliate never sends an affiliate id.
 *
 *   pending → under_review → approved → processing → paid
 *   pending / under_review → rejected · pending / under_review / approved → cancelled
 *   processing → failed          (rejected, cancelled and failed return the money to available)
 */

import { http } from "./client";
import type { ApiWalletTxn, Pagination } from "./wallet";

export type PayoutStatus =
  | "pending"
  | "under_review"
  | "approved"
  | "processing"
  | "paid"
  | "rejected"
  | "cancelled"
  | "failed";
export type PayoutMethod = "bank_transfer" | "jazzcash" | "easypaisa";

export interface ApiPayout {
  /** PAY-000123 */
  id: string;
  status: PayoutStatus;
  statusLabel: string;
  amount: number;
  currency: string;
  method: PayoutMethod;
  methodLabel: string;
  /** Always masked, e.g. "•••• 6702". */
  account: string | null;
  source: "affiliate" | "staff" | "sales_agent";
  notes: string | null;
  /** Rejection, cancellation or failure reason. */
  reason: string | null;
  /** Bank / wallet transaction reference once paid. */
  reference: string | null;
  requestedAt: string | null;
  reviewedAt: string | null;
  approvedAt: string | null;
  processedAt: string | null;
  paidAt: string | null;
  rejectedAt: string | null;
  cancelledAt: string | null;
  failedAt: string | null;
  updatedAt: string | null;
  /**
   * The payee. For a sales agent payout (ownerType sales_agent) this is filled from `payee`
   * (agent code and name) so every payout screen shows who is being paid. Staff also get the email.
   */
  affiliate: { id: string; name: string; code: string; status: string; email?: string };
  ownerType?: "affiliate" | "sales_agent" | undefined;
  payee?:
    | { type: string; id?: string; name: string; code?: string; status?: string; email?: string }
    | undefined;
  /** Staff only. */
  wallet?: { id: string; status: string };
  staffNote?: string | null;
  processingReference?: string | null;
  createdBy?: string | null;
}

export type PayoutCounts = Record<PayoutStatus | "all", number>;

export interface PayoutSummary {
  available: number;
  /** Reserved by open requests. */
  pending: number;
  pendingCount: number;
  paid: number;
  paidCount: number;
  /** Everything requested except rejected / cancelled. */
  requested: number;
  currency: string;
}

export interface PayoutDetailsBrief {
  method: PayoutMethod;
  methodLabel: string;
  bank: string | null;
  accountTitle: string | null;
  account: string | null;
  processingTime: string;
}

export interface PayoutEligibility {
  eligible: boolean;
  reasons: string[];
  available: number;
  minimum: number;
  /** min(single-payout maximum, available) */
  maximum: number;
  payoutDetails: PayoutDetailsBrief | null;
}

export interface PayoutList {
  items: ApiPayout[];
  pagination: Pagination;
  counts: PayoutCounts;
  filteredAmount: number;
  /** Affiliate only. */
  summary?: PayoutSummary;
  eligibility?: PayoutEligibility;
}

export interface PayoutStats {
  byStatus: Record<PayoutStatus, { count: number; amount: number }>;
  totalRequested: { count: number; amount: number };
  open: { count: number; amount: number };
  awaitingReview: number;
  totalPaid: number;
  paidThisMonth: { count: number; amount: number };
  currency: string;
}

export type PayoutActionKey =
  "review" | "approve" | "reject" | "cancel" | "process" | "complete" | "fail";

export interface PayoutOptions {
  minimum: number;
  maximum: number;
  currency: string;
  currencies: string[];
  methods: { key: PayoutMethod; label: string; processingTime: string }[];
  statuses: { id: PayoutStatus; label: string }[];
  /** Affiliate only. */
  eligibility?: PayoutEligibility;
  /** Staff only. */
  can?: { create: boolean; review: boolean; approve: boolean; process: boolean; cancel: boolean };
}

export interface PayoutLedgerRow {
  id: string;
  type: "reserve" | "paid" | "reversal";
  amount: number;
  availableBefore: number;
  availableAfter: number;
  reservedBefore: number;
  reservedAfter: number;
  paidBefore: number;
  paidAfter: number;
  reference: string | null;
  reason: string | null;
  at: string | null;
  /** Staff only. */
  by: string | null;
}

export interface PayoutDetail {
  payout: ApiPayout;
  payment: {
    method: PayoutMethod;
    methodLabel: string;
    bank: string | null;
    accountTitle: string | null;
    /** Full only for staff who send the money (payouts.process); masked for everyone else. */
    account: string | null;
    masked: boolean;
    processingTime: string;
  };
  wallet: {
    id: string;
    status: string;
    available: number;
    reserved: number;
    pending: number;
    lifetimePaid: number;
  };
  atRequest: { availableBefore: number; availableAfter: number } | null;
  timeline: {
    key: string;
    label: string;
    at: string | null;
    by: string | null;
    upcoming: boolean;
  }[];
  ledger: PayoutLedgerRow[];
  walletTransactions: ApiWalletTxn[];
  /** Affiliate only. */
  canCancel?: boolean;
  /** Staff only: which actions this user may take now, and why one is blocked. */
  actions?: Record<PayoutActionKey, { visible: boolean; blocked: string | null }>;
  reconciliation?: { ok: boolean; issues: string[] };
}

export type PayoutSort = "requested" | "amount" | "updated" | "status" | "affiliate";

export interface PayoutListParams {
  search?: string | undefined;
  /** Comma-separated statuses. */
  status?: string | undefined;
  method?: PayoutMethod | undefined;
  /** Staff only: AFF-0001 or partner code. */
  affiliate?: string | undefined;
  source?: "affiliate" | "staff" | "sales_agent" | undefined;
  /** Staff only: affiliate or sales agent payouts. */
  owner?: "affiliate" | "sales_agent" | undefined;
  /** Requested between (business days, YYYY-MM-DD). */
  date_from?: string | undefined;
  date_to?: string | undefined;
  amount_min?: string | undefined;
  amount_max?: string | undefined;
  sort?: PayoutSort | undefined;
  direction?: "asc" | "desc" | undefined;
  page?: number | undefined;
  per_page?: number | undefined;
}

export interface PayoutDetailsInput {
  method: PayoutMethod;
  bank?: string;
  accountTitle: string;
  account: string;
}

export interface PayoutRequestInput {
  /** PKR, up to 2 decimals — validated against the live balance by the backend. */
  amount: string;
  notes?: string;
  /** One per form: a double-submit returns the first request instead of reserving twice. */
  idempotencyKey: string;
  /** New payout details to save with the request (optional). */
  payout?: PayoutDetailsInput;
}

export interface PayoutCreateResult {
  payout: PayoutDetail;
  duplicate: boolean;
}

const clean = (params: object) => {
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "" && value !== null) query[key] = String(value);
  }
  return query;
};
const path = (id: string) => `/api/payouts/${encodeURIComponent(id)}`;

/** Sales agent payouts carry no affiliate — the payee (the agent) takes its place on screen. */
function normalize(p: ApiPayout): ApiPayout {
  if (p.affiliate) return p;
  const payee = p.payee;
  return {
    ...p,
    affiliate: {
      id: payee?.id ?? "",
      name: payee?.name ?? "Sales agent",
      code: payee?.code ?? "",
      status: payee?.status ?? "",
      ...(payee?.email ? { email: payee.email } : {}),
    },
  };
}
const normalizeList = (l: PayoutList): PayoutList => ({ ...l, items: l.items.map(normalize) });
const normalizeDetail = (d: PayoutDetail): PayoutDetail => ({ ...d, payout: normalize(d.payout) });
const minePath = (id: string) => `/api/affiliates/me/payouts/${encodeURIComponent(id)}`;

export const payoutApi = {
  options: () => http.get<PayoutOptions>("/api/payouts/options"),

  // The signed-in affiliate's own payouts (ownership is enforced by the API).
  mine: (params: Omit<PayoutListParams, "affiliate" | "source"> = {}) =>
    http.get<PayoutList>("/api/affiliates/me/payouts", clean(params)),
  mineGet: (id: string) => http.get<PayoutDetail>(minePath(id)),
  request: (input: PayoutRequestInput) =>
    http.post<PayoutCreateResult>("/api/affiliates/me/payouts", input),
  mineCancel: (id: string, reason = "") =>
    http.post<PayoutDetail>(`${minePath(id)}/cancel`, { reason }),

  // Staff (payouts.view; each action has its own permission).
  list: (params: PayoutListParams = {}) =>
    http.get<PayoutList>("/api/payouts", clean(params)).then(normalizeList),
  stats: () => http.get<PayoutStats>("/api/payouts/stats"),
  get: (id: string) => http.get<PayoutDetail>(path(id)).then(normalizeDetail),
  create: (input: { affiliate: string; amount: string; notes?: string; idempotencyKey: string }) =>
    http.post<PayoutCreateResult>("/api/payouts", input),
  review: (id: string) => http.post<PayoutDetail>(`${path(id)}/review`, {}).then(normalizeDetail),
  approve: (id: string, note = "") =>
    http.post<PayoutDetail>(`${path(id)}/approve`, { note }).then(normalizeDetail),
  reject: (id: string, reason: string) =>
    http.post<PayoutDetail>(`${path(id)}/reject`, { reason }).then(normalizeDetail),
  cancel: (id: string, reason: string) =>
    http.post<PayoutDetail>(`${path(id)}/cancel`, { reason }).then(normalizeDetail),
  process: (id: string, reference = "") =>
    http.post<PayoutDetail>(`${path(id)}/process`, { reference }).then(normalizeDetail),
  complete: (id: string, reference: string) =>
    http.post<PayoutDetail>(`${path(id)}/complete`, { reference }).then(normalizeDetail),
  fail: (id: string, reason: string) =>
    http.post<PayoutDetail>(`${path(id)}/fail`, { reason }).then(normalizeDetail),
};

/** Every page of a staff payout query (for CSV export), up to `limit` rows. */
export async function allPayouts(
  fetchPage: (page: number) => Promise<PayoutList>,
  limit = 5000,
): Promise<ApiPayout[]> {
  const rows: ApiPayout[] = [];
  for (let page = 1; rows.length < limit; page++) {
    const r = await fetchPage(page);
    rows.push(...r.items);
    if (page >= r.pagination.totalPages) break;
  }
  return rows.slice(0, limit);
}

export const PAYOUT_STATUSES: PayoutStatus[] = [
  "pending",
  "under_review",
  "approved",
  "processing",
  "paid",
  "rejected",
  "cancelled",
  "failed",
];
export const OPEN_PAYOUT_STATUSES: PayoutStatus[] = [
  "pending",
  "under_review",
  "approved",
  "processing",
];
