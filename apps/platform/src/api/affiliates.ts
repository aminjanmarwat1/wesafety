/**
 * Affiliates (/api/affiliates). An affiliate is a platform user (role affiliate) plus their
 * affiliate record. Staff manage them with the affiliates.* permissions; the signed-in affiliate
 * reads and edits only their own record through the `me` endpoints. Status changes go through
 * the actions below. Commission figures come from the real commissions table (see
 * src/api/commissions.ts); the commission rate here is the affiliate's own base rate.
 */

import { http } from "./client";
import type { ApiAffiliateLink } from "./affiliate-links";
import type { ApiReferral } from "./referrals";
import type { ApiWallet } from "./wallet";

export type ApiAffiliateStatus = "pending" | "active" | "suspended" | "rejected" | "inactive";
export type ApiPartnerType = "individual" | "influencer" | "agency" | "corporate";
export type ApiPayoutMethod = "bank_transfer" | "jazzcash" | "easypaisa";

export interface ApiAffiliate {
  /** AFF-0001 */
  id: string;
  /** Partner code — also accepted as a referral code (?ref=). Never changes. */
  code: string;
  name: string;
  email: string;
  phone: string | null;
  city: string | null;
  contactPerson: string | null;
  website: string | null;
  partnerType: ApiPartnerType;
  partnerTypeLabel: string;
  tier: string | null;
  status: ApiAffiliateStatus;
  statusReason: string | null;
  /** The affiliate's own commission % (a base rate below custom rules); null = each course's own rate. */
  commissionRate: number | null;
  pitch: string | null;
  /** Account number is masked (•••• 1234); never returned in full. */
  payout: {
    method: ApiPayoutMethod;
    methodLabel: string;
    bank: string | null;
    accountTitle: string | null;
    account: string | null;
  } | null;
  joinedAt: string;
  approvedAt: string | null;
  suspendedAt: string | null;
  rejectedAt: string | null;
  updatedAt: string;
  /** Staff only. */
  notes?: string | null;
  approvedBy?: string | null;
  lastLoginAt?: string | null;
}

/** Real figures from MySQL for a date window. Revenue = net paid on paid attributed orders. */
export interface AffiliateTotals {
  clicks: number;
  uniqueVisitors: number;
  /** Every referral: visitors who clicked + learners who entered a code. */
  leads: number;
  /** Referred learners who registered. */
  signups: number;
  /** Referrals whose learner paid an attributed order. */
  conversions: number;
  orders: number;
  paidOrders: number;
  revenue: number;
  /** conversions ÷ signups, %. */
  conversionRate: number;
  /** Real commission earned in the window (payable = pending + available + paid). */
  commission: CommissionSummary;
}

/** Commission money earned in a window (from the commissions table). */
export interface CommissionSummary {
  earned: number;
  count: number;
  pending: number;
  available: number;
  paid: number;
  reversed: number;
  cancelled: number;
  validationDays?: number;
}

export interface AffiliateListMetrics {
  clicks: number;
  leads: number;
  signups: number;
  conversions: number;
  orders: number;
  revenue: number;
  conversionRate: number;
  /** Payable commission earned in the metrics period. */
  commission: number;
}

export interface AffiliateListItem extends ApiAffiliate {
  metrics: AffiliateListMetrics;
}

export type AffiliateSort =
  | "name"
  | "joined"
  | "status"
  | "clicks"
  | "leads"
  | "signups"
  | "conversions"
  | "revenue"
  | "commission";
export type AffiliatePeriod = "30d" | "90d" | "12m" | "all";

export interface AffiliateListParams {
  search?: string | undefined;
  status?: ApiAffiliateStatus | undefined;
  type?: ApiPartnerType | undefined;
  /** Joined date range. */
  date_from?: string | undefined;
  date_to?: string | undefined;
  /** Window for the metrics columns. */
  period?: AffiliatePeriod | undefined;
  sort?: AffiliateSort | undefined;
  direction?: "asc" | "desc" | undefined;
  page?: number | undefined;
  per_page?: number | undefined;
}

export interface AffiliateList {
  items: AffiliateListItem[];
  pagination: { page: number; perPage: number; total: number; totalPages: number };
  stats: {
    total: number;
    active: number;
    pending: number;
    suspended: number;
    rejected: number;
    inactive: number;
    totals: AffiliateTotals;
    top: { id: string; name: string; revenue: number; conversions: number } | null;
  };
}

export interface AttributedOrder {
  id: string;
  status: "pending" | "confirmed" | "completed" | "cancelled" | "refunded";
  paymentStatus: string;
  student: { id: string; name: string };
  courseTitle: string | null;
  itemCount: number;
  total: number;
  netPaid: number;
  referralId: string | null;
  /** Paid (confirmed/completed). Cancelled and refunded orders never count. */
  countsAsConversion: boolean;
  placedAt: string;
}

export interface AffiliateActivity {
  id: string;
  kind: "account" | "admin" | "link" | "referral" | "conversion";
  action: string;
  text: string;
  actor: string;
  at: string;
}

export interface AffiliateDetail {
  affiliate: ApiAffiliate;
  metrics: { lifetime: AffiliateTotals; last30: AffiliateTotals; prev30: AffiliateTotals };
  /** Rank by lifetime revenue among active affiliates (null when no revenue). */
  rank: number | null;
  links: ApiAffiliateLink[];
  referrals: ApiReferral[];
  orders: AttributedOrder[];
  activity: AffiliateActivity[];
  /** The affiliate's wallet (staff with wallets.view; null otherwise). */
  wallet: ApiWallet | null;
  can: {
    edit: boolean;
    approve: boolean;
    suspend: boolean;
    deactivate: boolean;
    manageLinks: boolean;
    reviewReferrals: boolean;
    viewCommissions: boolean;
    viewWallet: boolean;
  };
  /** Highest custom commission rate this user may set. */
  adminMaxRate: number;
}

export interface PerformanceSeriesPoint {
  date: string;
  label: string;
  granularity: "day" | "week" | "month";
  clicks: number;
  leads: number;
  signups: number;
  conversions: number;
  revenue: number;
  /** Payable commission earned in the bucket. */
  commission: number;
}

export interface AffiliatePerformance {
  range: { from: string; to: string; granularity: "day" | "week" | "month" };
  totals: AffiliateTotals;
  /** The same-length period just before. */
  previous: AffiliateTotals;
  series: PerformanceSeriesPoint[];
  links: ApiAffiliateLink[];
  courses: {
    courseId: number;
    code: string;
    title: string;
    orders: number;
    paidOrders: number;
    revenue: number;
  }[];
  recentReferrals: ApiReferral[];
  /** Staff, all affiliates only: top 10 by revenue in the range. */
  leaderboard: {
    id: string;
    name: string;
    code: string;
    status: ApiAffiliateStatus;
    orders: number;
    revenue: number;
    commission: number;
  }[];
  commission: CommissionSummary;
}

export interface PerformanceParams {
  date_from?: string | undefined;
  date_to?: string | undefined;
  /** Staff: one affiliate (AFF-0001 or partner code). */
  affiliate?: string | undefined;
}

export interface AffiliateMe {
  affiliate: ApiAffiliate;
  lifetime: AffiliateTotals;
  defaultLink: ApiAffiliateLink | null;
  attributionDays: number;
  /** Lifetime commission money. */
  commission: CommissionSummary;
}

export interface PayoutInput {
  method: ApiPayoutMethod | "";
  bank?: string;
  accountTitle?: string;
  /** Blank keeps the saved account. */
  account?: string;
}

export interface AffiliateInput {
  name: string;
  email: string;
  phone: string;
  city?: string;
  website?: string;
  contactPerson?: string;
  partnerType?: ApiPartnerType;
  pitch?: string;
  tier?: string;
  notes?: string;
  commissionRate?: number | null;
  payout?: PayoutInput;
}

export interface CreateAffiliateInput extends AffiliateInput {
  /** New affiliates start active (needs affiliates.approve) or pending. */
  status?: "active" | "pending";
  /** Optional custom partner code; generated from the name otherwise. */
  referralCode?: string;
  /** Optional temporary password (must change on first sign-in). */
  temporaryPassword?: string;
}

export interface AffiliateApplication {
  name: string;
  email: string;
  phone: string;
  password: string;
  city?: string;
  website?: string;
  partnerType?: ApiPartnerType;
  pitch?: string;
  acceptTerms: boolean;
}

export interface UpdateMeInput {
  name?: string;
  phone?: string;
  city?: string;
  website?: string;
  payout?: PayoutInput;
}

const path = (id: string) => `/api/affiliates/${encodeURIComponent(id)}`;
const clean = (params: object) => {
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query[key] = String(value);
  }
  return query;
};

export const affiliatesApi = {
  list: (params: AffiliateListParams = {}) =>
    http.get<AffiliateList>("/api/affiliates", clean(params)),
  get: (id: string) => http.get<AffiliateDetail>(path(id)),
  create: (body: CreateAffiliateInput) => http.post<AffiliateDetail>("/api/affiliates", body),
  update: (id: string, body: Partial<AffiliateInput>) => http.put<AffiliateDetail>(path(id), body),
  approve: (id: string) => http.post<AffiliateDetail>(`${path(id)}/approve`),
  reject: (id: string, reason: string) =>
    http.post<AffiliateDetail>(`${path(id)}/reject`, { reason }),
  suspend: (id: string, reason: string) =>
    http.post<AffiliateDetail>(`${path(id)}/suspend`, { reason }),
  activate: (id: string) => http.post<AffiliateDetail>(`${path(id)}/activate`),
  /** Disables the affiliate and their sign-in (history is kept). */
  deactivate: (id: string, reason?: string) =>
    http.post<AffiliateDetail>(`${path(id)}/deactivate`, reason ? { reason } : {}),
  /** Staff: all affiliates, or one with `affiliate`. */
  performance: (params: PerformanceParams = {}) =>
    http.get<AffiliatePerformance>("/api/affiliates/performance", clean(params)),

  /** Public application form — the account starts pending until staff approve it. */
  register: (body: AffiliateApplication) =>
    http.post<{ affiliate: { code: string; status: "pending"; name: string; email: string } }>(
      "/api/affiliates/register",
      body,
    ),

  me: () => http.get<AffiliateMe>("/api/affiliates/me"),
  updateMe: (body: UpdateMeInput) => http.put<AffiliateMe>("/api/affiliates/me", body),
  myPerformance: (params: Omit<PerformanceParams, "affiliate"> = {}) =>
    http.get<AffiliatePerformance>("/api/affiliates/me/performance", clean(params)),
};

/** The full referral URL for a link path, on whatever origin the app is served from. */
export function referralUrl(path: string) {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return `${origin}${path}`;
}
