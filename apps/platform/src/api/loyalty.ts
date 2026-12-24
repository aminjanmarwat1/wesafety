/**
 * Loyalty & Rewards (/api/loyalty*, /api/me/loyalty*). Students earn points from real events —
 * course purchases (per PKR 100 paid), course completions and the welcome bonus — and spend them
 * on catalogue rewards. Every number is computed by the backend from the points ledger; React
 * never sends a balance, a tier or a points amount it wants credited. Points are not cash.
 */

import { dateRangeBounds, type DateRangeValue } from "@/lib/dateRange";
import { http } from "./client";
import type { Pagination } from "./wallet";

export type TierName = "Bronze" | "Silver" | "Gold" | "Platinum";
export type EarnKey = "purchase" | "completion" | "welcome";
export type ActivitySource = EarnKey | "adjustment" | "redemption" | "expiry";
export type ActivityType = "earned" | "redeemed" | "adjusted" | "reversed" | "returned" | "expired";
export type EntryStatus = "posted";
export type RewardCategory =
  "discount" | "exam" | "materials" | "merchandise" | "course" | "session";
export type RewardStatus = "active" | "draft" | "archived";
export type RedemptionStatus = "pending" | "approved" | "completed" | "rejected" | "cancelled";

export const TIER_NAMES: TierName[] = ["Bronze", "Silver", "Gold", "Platinum"];
export const ACTIVITY_TYPES: ActivityType[] = [
  "earned",
  "redeemed",
  "adjusted",
  "reversed",
  "returned",
  "expired",
];
export const ACTIVITY_SOURCES: ActivitySource[] = [
  "purchase",
  "completion",
  "welcome",
  "adjustment",
  "redemption",
  "expiry",
];
export const REDEMPTION_STATUSES: RedemptionStatus[] = [
  "pending",
  "approved",
  "completed",
  "rejected",
  "cancelled",
];
export const REWARD_CATEGORIES: RewardCategory[] = [
  "discount",
  "exam",
  "materials",
  "course",
  "session",
  "merchandise",
];

export interface MemberRef {
  /** Student code, e.g. STU-10483 */
  id: string;
  name: string;
  email: string;
  tier: TierName;
}

export interface ActivityRow {
  /** LTX-000123 */
  id: string;
  user: MemberRef;
  activity: string;
  /** Signed: + credit, − debit. */
  points: number;
  balanceAfter: number;
  type: ActivityType;
  source: ActivitySource;
  status: EntryStatus;
  at: string;
  ref: {
    kind: "order" | "enrollment" | "redemption" | "adjustment" | "none";
    id: string | null;
    label: string;
  };
  actor: string;
}

export interface ActivityQuery {
  search: string;
  type: ActivityType | "all";
  source: ActivitySource | "all";
  tier: TierName | "all";
  date: DateRangeValue;
  sort: "date" | "points";
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
}

export interface ActivityResult {
  items: ActivityRow[];
  total: number;
  page: number;
  pageCount: number;
  summary: { earned: number; redeemed: number; net: number };
}

export interface MemberSummary {
  studentId: string;
  tier: TierName;
  balance: number;
  lifetime: number;
  reserved: number;
  redeemed: number;
  expired: number;
  nextTier: { name: TierName; at: number } | null;
  lastActivityAt: string | null;
}

export interface MemberRow extends MemberSummary {
  id: string;
  name: string;
  email: string;
  status: "active" | "suspended";
  studentStatus: string;
}

export interface MemberList {
  items: MemberRow[];
  pagination: Pagination;
}

export interface LoyaltyOverview {
  kpis: {
    issued: number;
    issuedLast30: number;
    redeemed: number;
    redeemedLast30: number;
    expired: number;
    members: number;
    activeMembers: number;
    activeAccounts: number;
    pending: { count: number; points: number };
    outstanding: number;
  };
  monthly: { label: string; issued: number; redeemed: number }[];
  tiers: { name: TierName; at: number; members: number }[];
  sources: { source: ActivitySource; points: number }[];
  topMembers: (MemberRef & { balance: number; lifetime: number })[];
  popularRewards: { id: string; name: string; redemptions: number; points: number }[];
  recent: ActivityRow[];
}

export interface RuleVersion {
  from: string | null;
  value: number;
  active: boolean;
  by: string;
  note: string;
}

export interface RuleView {
  key: EarnKey;
  name: string;
  description: string;
  unit: "per_100" | "fixed";
  min: number;
  max: number;
  current: RuleVersion;
  versions: RuleVersion[];
  last30: { events: number; points: number };
}

export interface LoyaltyReward {
  /** LR-001 */
  id: string;
  name: string;
  description: string;
  category: RewardCategory;
  fulfilment: "digital" | "physical";
  pointsRequired: number;
  valuePkr: number | null;
  stock: number | null;
  minTier: TierName;
  limitPerMember: number | null;
  status: RewardStatus;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface RewardRow extends LoyaltyReward {
  redemptions: number;
  pointsRedeemed: number;
  pending: number;
  stockLeft: number | null;
}

export interface RewardsQuery {
  search: string;
  status: RewardStatus | "all";
  category: RewardCategory | "all";
  sort: "points" | "redemptions" | "name";
  dir: "asc" | "desc";
}

export interface RewardsResult {
  items: RewardRow[];
  stats: {
    active: number;
    draft: number;
    archived: number;
    redemptions: number;
    pointsRedeemed: number;
  };
}

export interface RewardInput {
  name: string;
  description: string;
  category: RewardCategory;
  fulfilment: "digital" | "physical";
  pointsRequired: number;
  valuePkr: number | null;
  stock: number | null;
  minTier: TierName;
  limitPerMember: number | null;
  status: "active" | "draft";
}

export interface RedemptionRow {
  /** RDM-00012 */
  id: string;
  user: MemberRef;
  reward: {
    id: string;
    name: string;
    category: RewardCategory | null;
    fulfilment: "digital" | "physical";
  };
  points: number;
  status: RedemptionStatus;
  requestedAt: string;
  completedAt: string | null;
  code: string | null;
  channel: "Learner portal" | "Admin";
}

export interface RedemptionQuery {
  search: string;
  status: RedemptionStatus | "all";
  rewardId: string | "all";
  fulfilment: "digital" | "physical" | "all";
  date: DateRangeValue;
  sort: "date" | "points";
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
}

export interface RedemptionsResult {
  items: RedemptionRow[];
  total: number;
  page: number;
  pageCount: number;
  counts: Record<RedemptionStatus, number>;
  stats: {
    pending: { count: number; points: number };
    approved: number;
    completed30: { count: number; points: number };
    rejected30: number;
  };
  rewards: { id: string; name: string }[];
}

export interface RedemptionStep {
  at: string;
  action: "requested" | "auto_approved" | "approved" | "completed" | "rejected" | "cancelled";
  actor: string;
  note: string;
}

export interface RedemptionDetail extends RedemptionRow {
  history: RedemptionStep[];
  rejectionReason: string | null;
  member: MemberSummary;
  rewardInfo: RewardRow | null;
  actions: { approve: boolean; complete: boolean; reject: boolean };
}

export interface RedemptionSettings {
  minBalance: number;
  autoApproveUpTo: number;
  maxPerMonth: number;
  physicalNeedsApproval: boolean;
  updatedAt: string | null;
  updatedBy: string;
}

export interface RewardSettingsView {
  settings: RedemptionSettings;
  locked: { label: string; value: string; description: string }[];
  tiers: { name: TierName; at: number; members: number }[];
}

export type RewardSettingsInput = Omit<RedemptionSettings, "updatedAt" | "updatedBy">;

export interface LoyaltyOptions {
  tiers: { name: TierName; at: number }[];
  adjustReasons: string[];
  categories: RewardCategory[];
  /** null = no limit (Super Admin). */
  limits: { adjust: number | null; rewardPoints: number | null; expiryMonths: number };
  can: { adjust: boolean; create: boolean; edit: boolean; delete: boolean; redemptions: boolean };
}

export interface MemberDetail {
  member: MemberRow;
  activity: ActivityRow[];
  redemptions: RedemptionRow[];
  reconciliation: { ok: boolean; issues: string[] };
}

export interface AdjustInput {
  direction: "add" | "remove";
  points: number;
  reason: string;
  notes: string;
  /** One per dialog: a double submit posts once. */
  idempotencyKey: string;
}

// ---------------------------------------------------------------- the learner's own

export interface MyReward {
  id: string;
  title: string;
  description: string;
  points: number;
  category: RewardCategory;
  fulfilment: "digital" | "physical";
  minTier: TierName;
  status: "available" | "locked";
  needed: number;
  /** Why it can't be redeemed besides points (tier, stock, limits). */
  lockedReason: string | null;
}

export interface MyLoyalty {
  available: number;
  reserved: number;
  lifetime: number;
  redeemed: number;
  expired: number;
  tier: TierName;
  nextTier: TierName;
  toNextTier: number;
  tiers: { name: TierName; at: number }[];
  rewards: MyReward[];
  next: { reward: MyReward; remaining: number } | null;
  redemptions: (RedemptionRow & { canCancel: boolean })[];
  expiryMonths: number;
  ways: { label: string; points: string }[];
  lastActivityAt: string | null;
  settings: { minBalance: number; maxPerMonth: number };
}

export interface RedeemResult {
  redemption: RedemptionDetail;
  duplicate: boolean;
  balance: number;
}

// ---------------------------------------------------------------- client

const clean = (params: object) => {
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "" && value !== null && value !== "all")
      query[key] = String(value);
  }
  return query;
};
const day = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** A date-range filter as business days for the API. */
export function rangeParams(date: DateRangeValue): { date_from?: string; date_to?: string } {
  const b = dateRangeBounds(date);
  return b ? { date_from: day(b[0]), date_to: day(b[1] - 1) } : {};
}

export const activityParams = (q: ActivityQuery) => ({
  search: q.search.trim(),
  type: q.type,
  source: q.source,
  tier: q.tier,
  ...rangeParams(q.date),
  sort: q.sort,
  direction: q.dir,
  page: q.page,
  per_page: q.pageSize,
});

export const redemptionParams = (q: RedemptionQuery) => ({
  search: q.search.trim(),
  status: q.status,
  reward: q.rewardId,
  fulfilment: q.fulfilment,
  ...rangeParams(q.date),
  sort: q.sort,
  direction: q.dir,
  page: q.page,
  per_page: q.pageSize,
});

export const loyaltyApi = {
  // Staff (loyalty.view; each change has its own permission).
  options: () => http.get<LoyaltyOptions>("/api/loyalty/options"),
  overview: () => http.get<LoyaltyOverview>("/api/loyalty/stats"),
  members: (params: Record<string, string | number | undefined>) =>
    http.get<MemberList>("/api/loyalty/members", clean(params)),
  member: (id: string) => http.get<MemberDetail>(`/api/loyalty/members/${encodeURIComponent(id)}`),
  adjust: (studentId: string, input: AdjustInput) =>
    http.post<{ transaction: ActivityRow; member: MemberSummary; duplicate: boolean }>(
      `/api/loyalty/members/${encodeURIComponent(studentId)}/adjustments`,
      input,
    ),
  activity: (q: ActivityQuery) =>
    http.get<ActivityResult>("/api/loyalty/transactions", clean(activityParams(q))),
  rules: () => http.get<RuleView[]>("/api/loyalty/rules"),
  updateRule: (key: EarnKey, input: { value: number; active: boolean; note: string }) =>
    http.put<RuleView>(`/api/loyalty/rules/${key}`, input),
  settings: () => http.get<RewardSettingsView>("/api/loyalty/settings"),
  saveSettings: (input: RewardSettingsInput) =>
    http.put<RewardSettingsView>("/api/loyalty/settings", input),
  rewards: (q: RewardsQuery) =>
    http.get<RewardsResult>(
      "/api/loyalty/rewards",
      clean({
        search: q.search.trim(),
        status: q.status,
        category: q.category,
        sort: q.sort,
        direction: q.dir,
      }),
    ),
  reward: (id: string) =>
    http.get<RewardRow & { recent: RedemptionRow[] }>(
      `/api/loyalty/rewards/${encodeURIComponent(id)}`,
    ),
  createReward: (input: RewardInput) =>
    http.post<RewardRow & { recent: RedemptionRow[] }>("/api/loyalty/rewards", input),
  updateReward: (id: string, input: RewardInput) =>
    http.put<RewardRow & { recent: RedemptionRow[] }>(
      `/api/loyalty/rewards/${encodeURIComponent(id)}`,
      input,
    ),
  setRewardStatus: (id: string, status: RewardStatus) =>
    http.post<RewardRow>(`/api/loyalty/rewards/${encodeURIComponent(id)}/status`, { status }),
  deleteReward: (id: string) => http.delete<null>(`/api/loyalty/rewards/${encodeURIComponent(id)}`),
  redemptions: (q: RedemptionQuery) =>
    http.get<RedemptionsResult>("/api/loyalty/redemptions", clean(redemptionParams(q))),
  redemption: (id: string) =>
    http.get<RedemptionDetail>(`/api/loyalty/redemptions/${encodeURIComponent(id)}`),
  approveRedemption: (id: string, note = "") =>
    http.post<RedemptionDetail>(`/api/loyalty/redemptions/${encodeURIComponent(id)}/approve`, {
      note,
    }),
  completeRedemption: (id: string, note = "") =>
    http.post<RedemptionDetail>(`/api/loyalty/redemptions/${encodeURIComponent(id)}/complete`, {
      note,
    }),
  rejectRedemption: (id: string, reason: string) =>
    http.post<RedemptionDetail>(`/api/loyalty/redemptions/${encodeURIComponent(id)}/reject`, {
      reason,
    }),

  // The signed-in learner (own account only).
  mine: () => http.get<MyLoyalty>("/api/me/loyalty"),
  mineTransactions: (params: { type?: string | undefined; page?: number; per_page?: number }) =>
    http.get<ActivityResult>("/api/me/loyalty/transactions", clean(params)),
  redeem: (reward: string, idempotencyKey: string) =>
    http.post<RedeemResult>("/api/me/loyalty/redemptions", { reward, idempotencyKey }),
  cancelOwn: (id: string) =>
    http.post<RedemptionDetail>(`/api/me/loyalty/redemptions/${encodeURIComponent(id)}/cancel`, {}),
};

/** Every page of a staff query (for CSV export), up to `limit` rows. */
export async function allPages<T>(
  fetchPage: (page: number) => Promise<{ items: T[]; pageCount: number }>,
  limit = 5000,
): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 1; rows.length < limit; page++) {
    const r = await fetchPage(page);
    rows.push(...r.items);
    if (page >= r.pageCount) break;
  }
  return rows.slice(0, limit);
}
