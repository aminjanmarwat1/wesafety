/**
 * Commissions (/api/commissions, /api/affiliates/me/commissions). One commission per paid,
 * attributed order item, created by the backend — React never sends amounts or statuses.
 *
 * pending (validation period) → available → paid (by the future payouts module).
 * cancelled: voided before it became available; reversed: refunded in full or clawed back.
 * Partial refunds reduce `payable` (amount − reversedAmount) and are listed as adjustments.
 */

import { http } from "./client";

export type ApiCommissionStatus = "pending" | "available" | "paid" | "cancelled" | "reversed";
export type ApiRuleSource = "rule" | "affiliate_rate" | "course_rate" | "default";
export type ApiRateType = "percent" | "fixed";

export interface ApiCommission {
  /** COM-000123 */
  id: string;
  status: ApiCommissionStatus;
  statusLabel: string;
  /** Why it was cancelled / reversed. */
  reason: string | null;
  voidSource: "refund" | "order_cancelled" | "referral" | "manual" | null;
  affiliate: { id: string; name: string; code: string; status: string };
  referral: {
    id: string;
    status: string;
    attributedAt: string | null;
    link: { code: string; name: string } | null;
  } | null;
  /** Affiliates never get the learner's email. */
  customer: { id: string; name: string; email?: string } | null;
  order: { id: string; status: string; paymentStatus: string };
  course: { id: number; code: string; title: string } | null;
  /** What was actually charged for the item (price × qty − discount, excl. tax) when it was paid. */
  basis: number;
  rateType: ApiRateType;
  /** Percent, or the fixed amount per unit. */
  rate: number;
  rateSummary: string;
  ruleSource: ApiRuleSource;
  ruleSourceLabel: string;
  /** Staff only. */
  ruleId: string | null;
  ruleName: string | null;
  /** Original commission (snapshot). */
  amount: number;
  /** Taken back by refunds so far. */
  reversedAmount: number;
  /** amount − reversedAmount while pending/available/paid, else 0. */
  payable: number;
  currency: string;
  earnedAt: string;
  validationDays: number;
  validationEndsAt: string;
  availableAt: string | null;
  approvedAt: string | null;
  paidAt: string | null;
  cancelledAt: string | null;
  reversedAt: string | null;
  createdAt: string;
}

export interface CommissionBucket {
  count: number;
  amount: number;
}

export interface CommissionStats {
  total: CommissionBucket;
  pending: CommissionBucket;
  available: CommissionBucket;
  paid: CommissionBucket;
  cancelled: CommissionBucket;
  reversed: CommissionBucket;
  all: number;
  thisMonth: number;
  previousMonth: number;
  months: { month: string; label: string; amount: number }[];
}

export interface CommissionList {
  items: ApiCommission[];
  pagination: { page: number; perPage: number; total: number; totalPages: number };
  stats: CommissionStats;
  /** Payable amount across every page of the current filter. */
  filteredPayable: number;
  validationDays: number;
}

export type CommissionSort =
  "date" | "amount" | "commission" | "status" | "affiliate" | "available";

export interface CommissionListParams {
  search?: string | undefined;
  status?: ApiCommissionStatus | "voided" | undefined;
  /** Staff only: AFF-0001 or partner code. */
  affiliate?: string | undefined;
  /** Staff only: learner number. */
  student?: string | undefined;
  /** Course id or code. */
  course?: string | undefined;
  /** Order number. */
  order?: string | undefined;
  date_from?: string | undefined;
  date_to?: string | undefined;
  sort?: CommissionSort | undefined;
  direction?: "asc" | "desc" | undefined;
  page?: number | undefined;
  per_page?: number | undefined;
}

export interface CommissionEvent {
  kind:
    | "order"
    | "payment"
    | "refund"
    | "created"
    | "validation"
    | "available"
    | "approved"
    | "paid"
    | "cancelled"
    | "reversed"
    | "restored"
    | "admin";
  at: string;
  text: string;
  actor: string;
  /** A scheduled step (the validation period ending). */
  upcoming: boolean;
}

export interface CommissionAdjustment {
  type: "refund";
  amount: number;
  reversedTotal: number;
  orderPaid: number;
  orderRefunded: number;
  reason: string | null;
  by: string | null;
  at: string;
}

export interface RuleCandidate {
  id: string | null;
  source: ApiRuleSource;
  sourceLabel: string;
  name: string;
  summary: string;
  amount: number;
}

export interface CommissionDetail {
  commission: ApiCommission;
  item: {
    id: number;
    listPrice: number | null;
    unitPrice: number;
    quantity: number;
    discount: number;
    tax: number;
    total: number;
  };
  order: {
    id: string;
    status: string;
    paymentStatus: string;
    total: number;
    amountPaid: number;
    amountRefunded: number;
    placedAt: string;
    paidAt: string | null;
  };
  validation: {
    days: number;
    startsAt: string;
    endsAt: string;
    elapsedDays: number;
    state: "running" | "complete" | "stopped";
  };
  adjustments: CommissionAdjustment[];
  timeline: CommissionEvent[];
  /** Staff only from here on. */
  affiliateInfo?: { email: string; currentRate: number | null };
  course?: { category: string | null; currentPrice: number | null };
  rule?: import("./commission-rules").ApiCommissionRule | null;
  otherCandidates?: RuleCandidate[];
  todayRule?: RuleCandidate | null;
  actions?: { approve: boolean; reverse: boolean; restore: boolean };
  reverseBlockedReason?: string | null;
}

export interface CommissionOptions {
  affiliates: { id: string; name: string; code: string }[];
  courses: { id: number; code: string; title: string }[];
  statuses: { id: ApiCommissionStatus; label: string }[];
  validationDays: number;
  currency: string;
  can: { approve: boolean; reverse: boolean; rules: boolean };
}

const clean = (params: object) => {
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "" && value !== null) query[key] = String(value);
  }
  return query;
};
const path = (id: string) => `/api/commissions/${encodeURIComponent(id)}`;

export const commissionsApi = {
  list: (params: CommissionListParams = {}) =>
    http.get<CommissionList>("/api/commissions", clean(params)),
  stats: (params: Pick<CommissionListParams, "affiliate" | "date_from" | "date_to"> = {}) =>
    http.get<CommissionStats>("/api/commissions/stats", clean(params)),
  options: () => http.get<CommissionOptions>("/api/commissions/options"),
  get: (id: string) => http.get<CommissionDetail>(path(id)),
  /** Pending → available before the validation period ends (commissions.edit). */
  approve: (id: string) => http.post<CommissionDetail>(`${path(id)}/approve`),
  /** Pending → cancelled, available → reversed, paid → reversed (Super Admin). */
  reverse: (id: string, reason: string) =>
    http.post<CommissionDetail>(`${path(id)}/reverse`, { reason }),
  /** Undo a staff or referral void. */
  restore: (id: string) => http.post<CommissionDetail>(`${path(id)}/restore`),

  /** The signed-in affiliate's own commissions (ownership is enforced by the API). */
  mine: (params: Omit<CommissionListParams, "affiliate" | "student"> = {}) =>
    http.get<CommissionList>("/api/affiliates/me/commissions", clean(params)),
  mineGet: (id: string) =>
    http.get<CommissionDetail>(`/api/affiliates/me/commissions/${encodeURIComponent(id)}`),
};

export const COMMISSION_STATUSES: ApiCommissionStatus[] = [
  "pending",
  "available",
  "paid",
  "cancelled",
  "reversed",
];
