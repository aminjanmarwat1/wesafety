/**
 * Referrals (/api/referrals): one per affiliate × visitor/learner, from the click to the
 * converting order. clicked → registered → qualified (order placed) → converted (order paid);
 * rejected (staff review / self-referral); expired (attribution window ended).
 *
 * Attribution is decided on the server — the last valid affiliate click before conversion,
 * inside the attribution window. The browser only carries a random visitor cookie; it never
 * sends an affiliate id. Referrals reward affiliates only (commission) — learners have no referral
 * codes and earn no loyalty points for referrals.
 */

import { http } from "./client";

export type ApiReferralStatus =
  "clicked" | "registered" | "qualified" | "converted" | "rejected" | "expired";
export type ApiReferralSource = "link" | "code" | "manual";

export interface ApiReferral {
  /** REF-000123 */
  id: string;
  status: ApiReferralStatus;
  statusLabel: string;
  reason: string | null;
  source: ApiReferralSource;
  sourceLabel: string;
  affiliate: { id: string; name: string; code: string };
  link: { code: string; name: string } | null;
  /** Null for visitors who haven't signed up. Affiliates don't see learners' emails. */
  customer: { id: string; name: string; email?: string } | null;
  landingPage: string | null;
  clicks: number;
  /** The converting order, or the latest attributed one. */
  order: { id: string; status: string } | null;
  orderCount: number;
  /** Net paid on paid attributed orders. */
  revenue: number;
  /** Payable commission earned through this referral (pending + available + paid). */
  commission: number;
  converted: boolean;
  clickedAt: string | null;
  registeredAt: string | null;
  qualifiedAt: string | null;
  convertedAt: string | null;
  rejectedAt: string | null;
  expiresAt: string | null;
  /** Registration date, else the click date. */
  date: string;
  createdAt: string;
}

export interface ReferralStats {
  total: number;
  clicked: number;
  registered: number;
  qualified: number;
  converted: number;
  rejected: number;
  expired: number;
  /** Referrals that reached a learner (not rejected). */
  learners: number;
  /** converted ÷ learners, %. */
  conversionRate: number;
  revenue: number;
  commission: number;
}

export interface ReferralList {
  items: ApiReferral[];
  pagination: { page: number; perPage: number; total: number; totalPages: number };
  stats: ReferralStats;
}

export interface ReferralListParams {
  search?: string | undefined;
  /** A stage, "learners" (hides anonymous clicks) or "pending" (registered + qualified). */
  status?: ApiReferralStatus | "learners" | "pending" | undefined;
  source?: ApiReferralSource | undefined;
  /** Staff only: AFF-0001 or partner code. */
  affiliate?: string | undefined;
  link?: string | undefined;
  date_from?: string | undefined;
  date_to?: string | undefined;
  sort?: "date" | "status" | "student" | "affiliate" | "revenue" | undefined;
  direction?: "asc" | "desc" | undefined;
  page?: number | undefined;
  per_page?: number | undefined;
}

export interface ReferralDetail {
  referral: ApiReferral;
  attribution: {
    model: string;
    windowDays: number;
    clicks: number;
    firstClickAt: string | null;
    lastClickAt: string | null;
    landingPage: string | null;
  };
  orders: {
    id: string;
    status: string;
    paymentStatus: string;
    courseTitle: string | null;
    total: number;
    netPaid: number;
    placedAt: string;
    paidAt: string | null;
    countsAsConversion: boolean;
  }[];
  timeline: {
    kind: "click" | "signup" | "order" | "payment" | "cancel" | "refund" | "admin" | "expiry";
    at: string;
    text: string;
  }[];
  actions: { reject: boolean; restore: boolean };
}

/** Commission statuses as stored; "awaiting" filters pending + available. */
export type RewardStatus = "pending" | "available" | "paid" | "cancelled" | "reversed";
export type RewardStatusFilter = RewardStatus | "awaiting";

/** One commission earned through a referral (staff view). */
export interface ReferralReward {
  /** COM-000123 */
  id: string;
  status: RewardStatus;
  statusLabel: string;
  referral: { id: string; status: ApiReferralStatus };
  affiliate: { id: string; name: string; code: string };
  customer: { id: string; name: string } | null;
  courseTitle: string | null;
  /** Order number. */
  order: string;
  amount: number;
  reversedAmount: number;
  /** What the affiliate keeps (0 once cancelled or reversed). */
  payable: number;
  earnedAt: string | null;
}

export interface ReferralRewards {
  items: ReferralReward[];
  pagination: { page: number; perPage: number; total: number; totalPages: number };
  /** Every referral commission — not the list filters. */
  stats: {
    count: number;
    referrals: number;
    generated: number;
    awaiting: number;
    paid: number;
    reversedCount: number;
    reversed: number;
  };
  topReferrers: {
    affiliate: { id: string; name: string; code: string };
    learners: number;
    converted: number;
    commission: number;
  }[];
  policy: { attributionDays: number; validationDays: number; minPayout: number };
}

export interface ReferralRewardsParams {
  search?: string | undefined;
  status?: RewardStatusFilter | undefined;
  page?: number | undefined;
  per_page?: number | undefined;
}

/**
 * The signed-in learner's own attribution: the affiliate partner whose link or code they joined
 * with, if any. Learners have no referral codes and earn no points for referrals.
 */
export interface LearnerReferral {
  referredBy: {
    partner: string;
    code: string;
    source: ApiReferralSource;
    sourceLabel: string;
    joinedAt: string | null;
  } | null;
}

const path = (id: string) => `/api/referrals/${encodeURIComponent(id)}`;

function toQuery(params: object): Record<string, string> {
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query[key] = String(value);
  }
  return query;
}

export const referralsApi = {
  list: (params: ReferralListParams = {}) =>
    http.get<ReferralList>("/api/referrals", toQuery(params)),
  get: (id: string) => http.get<ReferralDetail>(path(id)),
  /** Staff: commissions earned through referrals (referrals.view + commissions.view). */
  rewards: (params: ReferralRewardsParams = {}) =>
    http.get<ReferralRewards>("/api/referrals/rewards", toQuery(params)),
  /** Learner: how they joined (their own attribution only). */
  mine: () => http.get<LearnerReferral>("/api/learner/referral"),
  reject: (id: string, reason: string) =>
    http.post<ReferralDetail>(`${path(id)}/reject`, { reason }),
  restore: (id: string) => http.post<ReferralDetail>(`${path(id)}/restore`),

  /** Public: records a referral click for this visitor (sets an HttpOnly visitor cookie). */
  track: (code: string, landingPage: string, referrer?: string) =>
    http.post<{ valid: boolean; code?: string; counted?: boolean }>("/api/referrals/track", {
      code,
      landingPage,
      ...(referrer ? { referrer } : {}),
    }),
  /** Public: is this a referral code we accept? */
  lookup: (code: string) =>
    http.get<{ valid: boolean; code?: string; kind?: "affiliate" }>("/api/referrals/lookup", {
      code,
    }),
};
