/**
 * Sales Agent portal (/api/sales/*). Everything is the signed-in agent's own pipeline, read from
 * the Core PHP API: leads and follow-ups (sales_leads), customers (the students their converted
 * leads point to), orders sold through OrderService (sales_orders attribution), seats
 * (enrollments), commissions (source_type sales_agent), their sales wallet and payouts.
 * Prices, totals, commission, balances and targets are calculated by the backend; React never
 * sends a sales agent id, a price it wants charged or an amount it wants credited.
 * Notifications use src/api/notifications.ts; Settings types live in src/services/salesAgentPortalApi.ts.
 */
import { portalPassword } from "@/api/auth";
import type { DateRangeValue } from "@/lib/dateRange";
import type { AffiliateRange } from "@/lib/affiliatePortal";
import { ApiError, http } from "./client";
import type { AccountSession } from "./settings";

// ---------------------------------------------------------------------------
// Types (the shapes the portal pages render)
// ---------------------------------------------------------------------------

export type SalesRange = AffiliateRange;

export type LeadStatus =
  "new" | "contacted" | "interested" | "follow_up" | "qualified" | "converted" | "lost";
export type LeadSource =
  "Website" | "Referral" | "Facebook" | "WhatsApp" | "Phone" | "Walk-in" | "Other";
/**
 * Pending (refund window, then validation) → available → paid on the next payout day.
 * Rejected: failed validation. Reversed: the order was refunded.
 */
export type CommissionStatus = "pending" | "available" | "paid" | "rejected" | "reversed";
export type PaymentMethod = "cash" | "bank_transfer" | "card" | "jazzcash" | "easypaisa";
export type FollowUpPriority = "high" | "medium" | "low";
export type LeadPriority = FollowUpPriority;
export type FollowUpStatus = "due" | "done" | "overdue" | "cancelled";
export type ContactChannel = "call" | "whatsapp" | "email" | "meeting";

export interface SalesLead {
  id: string;
  name: string;
  email: string | null;
  phone: string;
  course: string;
  source: LeadSource;
  status: LeadStatus;
  /** Furthest funnel stage reached: 0 unqualified · 1 qualified · 2 interested · 3 converted. */
  stage: 0 | 1 | 2 | 3;
  priority: LeadPriority;
  /** What the lead is worth if they enrol (usually the course price). */
  expectedValue: number;
  notes: string;
  lostReason: string | null;
  /** When the lead was assigned to this agent. */
  createdAt: string;
  lastContactAt: string | null;
  nextFollowUpAt: string | null;
  /** Course id (the course is also given by title). */
  courseId?: string | null | undefined;
  /** The customer's student number once converted. */
  customerId?: string | null | undefined;
}

export type LeadActivityKind =
  "created" | "contact" | "status" | "follow_up" | "edited" | "converted" | "lost";

export interface LeadActivity {
  id: string;
  kind: LeadActivityKind;
  at: string;
  title: string;
  detail: string | null;
}

/**
 * Stage 1.3.12: a website enquiry behind the lead — where it came from and the course it names. The fee is the one
 * the website publishes (USD / VND) or null when TST quotes; it is never the lead's expected value.
 */
export interface LeadWebsiteEnquiry {
  number: string;
  type: string;
  typeLabel: string;
  source: string;
  sourcePage: string | null;
  market: string;
  marketLabel: string;
  currency: string;
  course: {
    title: string | null;
    asWritten: string | null;
    recognised: boolean;
    ref: string | null;
    provider: string | null;
    request: "interest" | "registration" | "quotation" | null;
    requestLabel: string | null;
    format: string | null;
    publishedFee: { amount: string; currency: string; format: string } | null;
    feeNote: string;
    registrationLabel: string | null;
    link: "unrecognised" | "not_linked" | "linked" | "inactive";
    platformCourse: { code: string; title: string } | null;
  } | null;
  preferredDate: string | null;
  seats: string | null;
  receivedAt: string;
}

export interface LeadDetail {
  lead: SalesLead;
  /** Past and upcoming follow-ups, newest first. */
  followUps: FollowUp[];
  /** Everything that happened to the lead, newest first. */
  activity: LeadActivity[];
  orders: SalesOrder[];
  /** Stage 1.3.12: website enquiries linked to this lead (absent from older API versions). */
  websiteEnquiries?: LeadWebsiteEnquiry[];
}

export interface LeadsQuery {
  view: "pipeline" | "list";
  q: string;
  course: string;
  status: LeadStatus | "all";
  source: LeadSource | "all";
  priority: LeadPriority | "all";
  date: DateRangeValue;
  page: number;
  pageSize: number;
}

export interface PipelineColumn {
  status: LeadStatus;
  count: number;
  value: number;
  leads: SalesLead[];
}

export interface LeadsResult {
  rangeLabel: string;
  kpis: {
    total: number;
    newLeads: number;
    contacted: number;
    qualified: number;
    converted: number;
  };
  total: number;
  /** List view: the current page. */
  rows: SalesLead[];
  /** Pipeline view: every matching lead, grouped by stage. */
  columns: PipelineColumn[] | null;
}

export interface SalesOrder {
  id: string;
  leadId: string;
  customer: string;
  course: string;
  amount: number;
  commission: number;
  status: CommissionStatus;
  date: string;
  /** Paid in full, or on an instalment plan with `paid` received so far. */
  payment: PaymentStatus;
  paid: number;
  method: PaymentMethod;
  /** Course price before discount; `amount` is what the customer pays. */
  listPrice: number;
  discount: number;
  notes: string;
  /** When the order was fully paid (null while money is still due). */
  paidAt: string | null;
  refundedAt: string | null;
  refundReason: string | null;
  /** Why a commission was rejected. */
  commissionNote: string | null;
  /** The wallet payout that paid this commission out (null for older direct payments). */
  payoutId: string | null;
  /** The order's own status (pending · confirmed · completed · cancelled · refunded). */
  orderStatus?: string | undefined;
  /** Payments the agent recorded that TST hasn't verified yet. */
  awaitingVerification?: number | undefined;
}

/** Paid in full · on instalments · nothing received yet · money returned. */
export type PaymentStatus = "paid" | "partial" | "pending" | "refunded";

export interface OrdersQuery {
  q: string;
  course: string;
  payment: PaymentStatus | "all";
  date: DateRangeValue;
  page: number;
  pageSize: number;
}

export interface OrderRow extends SalesOrder {
  customerId: string;
}

export interface OrdersResult {
  rangeLabel: string;
  kpis: {
    total: number;
    paid: number;
    /** Awaiting payment + on instalments. */
    pending: number;
    partial: number;
    refunded: number;
    /** Order value, refunds excluded. */
    revenue: number;
    collected: number;
  };
  total: number;
  rows: OrderRow[];
}

export interface OrderTimelineItem {
  id: string;
  at: string;
  title: string;
  detail: string | null;
  tone: "default" | "success" | "warning" | "danger";
  /** Expected, not happened yet. */
  upcoming: boolean;
}

export interface OrderDetail {
  order: SalesOrder;
  customerId: string;
  customer: { name: string; phone: string; email: string | null; since: string };
  enrollment: Enrollment | null;
  commission: {
    amount: number;
    rate: number;
    status: CommissionStatus;
    availableAt: string;
    /** When it was paid out (payout or, before the wallet, direct bank payment). */
    paidAt: string | null;
    payoutId: string | null;
  };
  timeline: OrderTimelineItem[];
}

/** Where a commission is in its lifecycle; pending splits into refund window and validation. */
export type CommissionStage =
  "refund_window" | "validation" | "available" | "paid" | "rejected" | "reversed";

export interface CommissionRow {
  /** COM-000123, the commission number (see orderId for the order). */
  id: string;
  orderId: string;
  customerId: string;
  customer: string;
  course: string;
  orderAmount: number;
  rate: number;
  commission: number;
  status: CommissionStatus;
  stage: CommissionStage;
  /** Sale date. */
  date: string;
  availableAt: string;
  paidAt: string | null;
  payoutId: string | null;
}

export interface CommissionsQuery {
  q: string;
  status: CommissionStatus | "all";
  /** Narrows Pending to its refund-window or validation part (from the flow). */
  stage: "refund_window" | "validation" | "all";
  date: DateRangeValue;
  page: number;
  pageSize: number;
}

export interface CommissionsResult {
  rangeLabel: string;
  kpis: {
    /** Pending + available + paid (rejected and reversed excluded). */
    earned: number;
    pending: number;
    pendingCount: number;
    available: number;
    availableCount: number;
    /** Wallet balance you can withdraw (commission + rewards − payouts). */
    walletBalance: number;
    paid: number;
    paidCount: number;
    rejected: number;
    reversed: number;
  };
  flow: {
    sales: { count: number; amount: number };
    refundWindow: { count: number; amount: number };
    validation: { count: number; amount: number };
    available: { count: number; amount: number };
    paid: { count: number; amount: number };
    rejected: { count: number; amount: number };
    reversed: { count: number; amount: number };
  };
  total: number;
  rows: CommissionRow[];
}

export interface CommissionDetail {
  row: CommissionRow;
  order: SalesOrder;
  customer: { name: string; phone: string; email: string | null };
  refundWindowEnds: string;
  timeline: OrderTimelineItem[];
}

/** A signed-in session (shared account settings shape — no token, id or IP). */
export type AgentSession = AccountSession;

export interface SalesAgentProfile {
  agent: {
    name: string;
    agentId: string;
    phone: string;
    email?: string | undefined;
    department: string;
    region: string;
    manager: string;
    joinedAt: string;
    status: "active" | "suspended";
    /** Data URL of an uploaded photo, or null for initials. */
    photo: string | null;
  };
  sales: {
    commissionRate: number;
    monthlyTarget: number;
    /** Lifetime, refunds excluded. */
    totalSales: number;
    totalOrders: number;
    totalCustomers: number;
    /** Lifetime earned: pending + available + paid (rejected and reversed excluded). */
    totalCommission: number;
  };
  performance: {
    label: string;
    revenue: Kpi;
    orders: Kpi;
    conversionRate: Kpi;
    targetAchievement: Kpi;
  };
  security: { passwordChangedAt: string; sessions: AgentSession[] };
}

export interface ProfileUpdate {
  phone?: string | undefined;
  /** A data URL, or null to remove the photo. */
  photo?: string | null | undefined;
}

export type WalletTxnType = "commission" | "payout" | "refund" | "adjustment" | "reward";
export type WalletTxnStatus = "completed" | "pending" | "processing" | "reversed" | "rejected";
/** Pending (under review) → processing (being sent) → completed; or rejected. */
export type PayoutStatus = "pending" | "processing" | "completed" | "rejected";

export interface PayoutRow {
  id: string;
  amount: number;
  method: PayoutMethodId;
  methodLabel: string;
  methodDetail: string;
  eta: string;
  requestedAt: string;
  processedAt: string | null;
  status: PayoutStatus;
  note: string;
  reason: string | null;
  reference: string | null;
  /** The payout's own status (pending · under_review · approved · processing · paid · rejected · cancelled · failed). */
  stage?: string | undefined;
}

export interface PayoutsResult {
  kpis: {
    available: number;
    pending: number;
    pendingCount: number;
    processing: number;
    processingCount: number;
    paid: number;
    paidCount: number;
    lastPaidAt: string | null;
  };
  rows: PayoutRow[];
  eligible: boolean;
  eligibility: string;
}

export interface PayoutDetail {
  row: PayoutRow;
  timeline: OrderTimelineItem[];
  /** Commissions this payout paid out. */
  commissions: { count: number; amount: number };
  /** Bank charges booked against it. */
  charges: number;
  canCancel?: boolean | undefined;
}
export type PayoutMethodId = "bank" | "jazzcash" | "easypaisa";

export interface WalletTxn {
  id: string;
  type: WalletTxnType;
  description: string;
  detail: string | null;
  /** Signed: credits positive, payouts and deductions negative. */
  amount: number;
  /** Wallet balance after this entry; null while it doesn't affect the balance. */
  balance: number | null;
  status: WalletTxnStatus;
  date: string;
  /** CM-… for commission entries. */
  commissionId: string | null;
  /** What it relates to: an order (SO-…), payout (WP-…) or reward/adjustment (WR-…). */
  reference: string | null;
  /** Balance before this entry (null when it doesn't affect the balance). */
  previousBalance: number | null;
}

/** The Transactions page's filters (its data comes from src/api/transactions.ts). */
export interface LedgerQuery {
  q: string;
  type: WalletTxnType | "all";
  status: WalletTxnStatus | "all";
  date: DateRangeValue;
  page: number;
  pageSize: number;
}

export interface WalletSummary {
  openedAt: string;
  available: number;
  pending: number;
  /** Commission earned since the wallet opened (pending included). */
  lifetime: number;
  /** Completed payouts. */
  paid: number;
  /** Requested payouts still being processed. */
  processing: number;
  /** Reversals beyond the balance, recovered from future credits. */
  owed?: number | undefined;
  status?: string | undefined;
  minimumPayout: number;
  eligible: boolean;
  eligibility: string;
  methods: { id: PayoutMethodId; label: string; detail: string; eta: string }[];
  /** Daily commission earned since the wallet opened, by sale date. */
  series: { label: string; credited: number; pending: number }[];
  transactions: WalletTxn[];
}

export interface PayoutInput {
  amount: number;
  method: PayoutMethodId | "";
  note: string;
}

export type TargetMetric = "revenue" | "orders" | "customers" | "conversions";
export type TargetStatus = "on_track" | "at_risk" | "achieved" | "missed";

export interface TargetProgress {
  metric: TargetMetric;
  target: number;
  achieved: number;
  /** Rounded %, can pass 100. */
  pct: number;
  remaining: number;
  /** Where the month ends up at the current daily pace. */
  projected: number;
  status: TargetStatus;
  /** Still needed per remaining day (today included). */
  requiredDaily: number;
  /** Achieved so far ÷ days elapsed. */
  dailyAverage: number;
}

export interface TargetHistoryRow {
  /** YYYY-MM */
  key: string;
  period: string;
  current: boolean;
  target: number;
  achieved: number;
  pct: number;
  status: TargetStatus;
}

export interface TargetPacePoint {
  day: number;
  label: string;
  /** Cumulative achieved; null for days still to come. */
  actual: number | null;
  /** Where you'd need to be on a straight line to the target. */
  plan: number;
}

export interface SalesTargets {
  period: {
    label: string;
    start: string;
    end: string;
    daysInMonth: number;
    daysElapsed: number;
    /** Days left in the month, today included. */
    daysRemaining: number;
  };
  current: Record<TargetMetric, TargetProgress>;
  pace: Record<TargetMetric, TargetPacePoint[]>;
  history: Record<TargetMetric, TargetHistoryRow[]>;
}

export type PerformancePreset = "today" | "7d" | "30d" | "90d" | "year" | "custom";
export interface PerformanceRange {
  preset: PerformancePreset;
  from?: string | undefined;
  to?: string | undefined;
}

export interface PerformancePoint {
  label: string;
  revenue: number;
  orders: number;
  /** Orders from returning customers. */
  repeatOrders: number;
  leads: number;
  customers: number;
  /** customers ÷ leads for the bucket, % (null when no leads). */
  rate: number | null;
}

export interface CoursePerformance {
  course: string;
  leads: number;
  customers: number;
  orders: number;
  revenue: number;
  conversionRate: number;
  commission: number;
}

export interface SourcePerformance {
  source: LeadSource;
  leads: number;
  conversions: number;
  revenue: number;
  conversionRate: number;
}

export interface SalesPerformance {
  range: { label: string; granularity: "hour" | "day" | "week" | "month"; days: number };
  kpis: {
    revenue: Kpi;
    orders: Kpi;
    customers: Kpi;
    conversionRate: Kpi;
    averageOrderValue: Kpi;
    commission: Kpi;
  };
  series: PerformancePoint[];
  /** Where this period's leads got to: leads → contacted → qualified → interested → converted. */
  funnel: { stage: string; value: number }[];
  courses: CoursePerformance[];
  sources: SourcePerformance[];
}

/** Enrollments page: waiting for a batch · batch booked · in class · finished. */
export type EnrollmentStage =
  "pending" | "upcoming" | "active" | "completed" | "suspended" | "cancelled";

export interface EnrollmentRow extends Enrollment {
  stage: EnrollmentStage;
  customerId: string;
  student: string;
  phone: string;
  /** When the seat was bought (the order date). */
  enrolledAt: string;
  amount: number;
  payment: PaymentStatus;
  /** Course length in days, and which day the class is on (in progress only). */
  days: number;
  day: number | null;
  courseId?: string | undefined;
}

export interface EnrollmentsQuery {
  q: string;
  course: string;
  status: EnrollmentStage | "all";
  date: DateRangeValue;
  page: number;
  pageSize: number;
}

export interface EnrollmentsResult {
  rangeLabel: string;
  kpis: {
    total: number;
    /** Starting soon + in class. */
    active: number;
    inClass: number;
    upcoming: number;
    completed: number;
    pending: number;
    /** Paused by staff; not counted as active. */
    suspended: number;
    /** Pending because the order isn't paid yet. */
    awaitingPayment: number;
  };
  total: number;
  rows: EnrollmentRow[];
}

export interface EnrollmentDetail {
  row: EnrollmentRow;
  order: SalesOrder;
  student: { name: string; phone: string; email: string | null; since: string };
  milestones: { label: string; at: string | null; done: boolean }[];
  activity: OrderTimelineItem[];
}

export interface OrderPartyOption {
  leadId: string;
  customerId: string | null;
  name: string;
  phone: string;
  course: string;
  kind: "customer" | "lead";
}
export type EnrollmentStatus =
  "awaiting" | "upcoming" | "in_progress" | "completed" | "suspended" | "cancelled";
export type CustomerStatus = "active" | "inactive";
export type CustomerType = "new" | "repeat";

export interface Enrollment {
  id: string;
  leadId: string;
  orderId: string | null;
  course: string;
  /** Proposed start date; null until one is chosen. Not an LMS-confirmed schedule. */
  startsAt: string | null;
  endsAt: string | null;
  status: EnrollmentStatus;
}

export interface SalesCustomer {
  /** The customer's learner number, e.g. STU-10482 (their lead record is `leadId`). */
  id: string;
  leadId: string;
  name: string;
  email: string | null;
  phone: string;
  source: LeadSource;
  /** First purchase, or when they were added as a customer. */
  since: string;
  courses: string[];
  orders: number;
  totalValue: number;
  lastActivityAt: string;
  status: CustomerStatus;
  type: CustomerType;
  currentCourses: number;
}

export interface CustomersQuery {
  q: string;
  course: string;
  status: CustomerStatus | "all";
  type: CustomerType | "all";
  date: DateRangeValue;
  page: number;
  pageSize: number;
}

export interface CustomersResult {
  kpis: { total: number; newThisMonth: number; active: number; repeat: number };
  total: number;
  rows: SalesCustomer[];
}

export interface CustomerDetail {
  customer: SalesCustomer;
  lead: SalesLead;
  enrollments: Enrollment[];
  orders: SalesOrder[];
  followUps: FollowUp[];
  activity: LeadActivity[];
  lastContactAt: string | null;
  nextFollowUpAt: string | null;
  paidTotal: number;
}

export interface FollowUp {
  id: string;
  leadId: string;
  customer: string;
  course: string;
  at: string;
  priority: FollowUpPriority;
  status: FollowUpStatus;
  note: string;
}

export interface Kpi {
  value: number;
  /** % change vs the previous period of the same length; null when there's nothing to compare. */
  change: number | null;
}

export interface SalesPoint {
  label: string;
  revenue: number;
  orders: number;
  conversions: number;
}

export interface SalesDashboard {
  range: { label: string; granularity: "hour" | "day" | "week"; days: number };
  kpis: {
    leads: Kpi;
    newLeads: Kpi;
    customers: Kpi;
    sales: Kpi;
    conversionRate: Kpi;
    commission: Kpi;
    pendingCommission: number;
    pendingOrders: number;
    targetAchievement: Kpi;
  };
  series: SalesPoint[];
  funnel: { leads: number; qualified: number; interested: number; converted: number };
  target: { target: number; achieved: number; pct: number; remaining: number; label: string };
  recentLeads: SalesLead[];
  recentSales: SalesOrder[];
  followUps: FollowUp[];
  commissionRate: number;
}

export interface LeadInput {
  name: string;
  phone: string;
  course: string;
  source: LeadSource | "";
  email?: string | undefined;
  priority?: LeadPriority | undefined;
  /** Whole PKR; defaults to the course price. */
  expectedValue?: number | undefined;
  notes?: string | undefined;
  /** Optional first follow-up: YYYY-MM-DD + HH:MM. */
  followUpDate?: string | undefined;
  followUpTime?: string | undefined;
}
export interface LeadEditInput {
  name: string;
  email: string;
  phone: string;
  course: string;
  source: LeadSource | "";
  priority: LeadPriority;
  expectedValue: number;
  notes: string;
}
export interface ContactInput {
  channel: ContactChannel;
  note: string;
}
export interface CustomerInput {
  name: string;
  phone: string;
  course: string;
  email?: string | undefined;
  source?: LeadSource | undefined;
  /** When given, the customer's first order is recorded too. */
  amount?: number | undefined;
  payment?: Exclude<PaymentStatus, "refunded"> | undefined;
  notes?: string | undefined;
}
export interface CustomerEditInput {
  name: string;
  email: string;
  phone: string;
  notes: string;
}
export interface OrderInput {
  leadId: string;
  course: string;
  /** Subtotal before `discount` (without a discount, what they pay). */
  amount: number;
  /** Paid in full, on instalments, or not yet received. */
  payment?: Exclude<PaymentStatus, "refunded"> | undefined;
  discount?: number | undefined;
  method?: PaymentMethod | undefined;
  notes?: string | undefined;
}
export interface EnrollInput {
  course: string;
  /** Batch start day, YYYY-MM-DD (from `upcomingBatches`). */
  batch: string;
  /** Needed only when the course hasn't been paid for yet. */
  amount?: number | undefined;
  payment?: Exclude<PaymentStatus, "refunded"> | undefined;
}
export interface FollowUpInput {
  leadId: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  priority: FollowUpPriority;
  note: string;
  /** Recording a follow-up usually means a call just happened; scheduling one doesn't. */
  contacted?: boolean | undefined;
}
/** A field the API rejected (422) — forms focus `field` and show `message` next to it. */
export class SalesFieldError extends Error {
  constructor(
    readonly field: string,
    message: string,
  ) {
    super(message);
  }
}

/** Reference data for the portal's forms (GET /api/sales/meta). */
export interface SalesCourse {
  id: string;
  title: string;
  /** Price now (the sale price when lower). */
  price: number;
  /** Length in days. */
  days: number;
}

export interface SalesMeta {
  courses: SalesCourse[];
  /** The agent's commission % on new sales. */
  commissionRate: number;
  /** Days a commission stays pending (refund window + check). */
  pendingDays: number;
  refundWindowDays: number;
  minimumPayout: number;
  /** Whether the agent may give discounts (orders.override_price). */
  canDiscount: boolean;
  sources: LeadSource[];
  statuses: LeadStatus[];
  priorities: LeadPriority[];
  lostReasons: string[];
  /** Upcoming batch start days (YYYY-MM-DD). */
  batches: string[];
  paymentMethods: { value: PaymentMethod; label: string }[];
  currency: string;
}

// ---------------------------------------------------------------------------
// Constants (the same lists the backend validates against)
// ---------------------------------------------------------------------------

export const LEAD_SOURCES: LeadSource[] = [
  "Website",
  "Referral",
  "Facebook",
  "WhatsApp",
  "Phone",
  "Walk-in",
  "Other",
];
/** Pipeline stages, left to right. */
export const LEAD_STATUSES: LeadStatus[] = [
  "new",
  "contacted",
  "interested",
  "follow_up",
  "qualified",
  "converted",
  "lost",
];
export const LEAD_PRIORITIES: LeadPriority[] = ["high", "medium", "low"];
export const LOST_REASONS = [
  "Fee too high",
  "Chose another institute",
  "Couldn't reach them",
  "Batch dates don't suit",
  "Not eligible yet",
  "No longer interested",
];

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

type Query = Record<string, string | number | null | undefined>;

const enc = encodeURIComponent;

function rangeQuery(range: {
  preset: string;
  from?: string | undefined;
  to?: string | undefined;
}): Query {
  return {
    preset: range.preset,
    from: range.preset === "custom" ? range.from : undefined,
    to: range.preset === "custom" ? range.to : undefined,
  };
}

function dateQuery(date: DateRangeValue): Query {
  return {
    date: date.preset,
    from: date.preset === "custom" ? date.from : undefined,
    to: date.preset === "custom" ? date.to : undefined,
  };
}

const all = (v: string) => (v === "all" ? undefined : v);

/** Writes: a 422 becomes a SalesFieldError on its first field so the form can point at it. */
async function write<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (e) {
    if (e instanceof ApiError && e.status === 422) {
      const first = e.firstField;
      throw new SalesFieldError(first ? first[0] : "form", first ? first[1] : e.message);
    }
    throw e;
  }
}

export const salesAgentApi = {
  meta: () => http.get<SalesMeta>("/api/sales/meta"),
  dashboard: (range: SalesRange) =>
    http.get<SalesDashboard>("/api/sales/dashboard", rangeQuery(range)),
  leadOptions: () =>
    http.get<{
      open: { id: string; name: string; course: string; status: LeadStatus }[];
      customers: { id: string; name: string; course: string; status: LeadStatus }[];
    }>("/api/sales/leads/options"),
  leads: (q: LeadsQuery) =>
    http.get<LeadsResult>("/api/sales/leads", {
      view: q.view,
      q: q.q || undefined,
      course: all(q.course),
      status: all(q.status),
      source: all(q.source),
      priority: all(q.priority),
      page: q.page,
      page_size: q.pageSize,
      ...dateQuery(q.date),
    }),
  lead: (id: string) => http.get<LeadDetail>(`/api/sales/leads/${enc(id)}`),
  addLead: (input: LeadInput) => write(http.post<SalesLead>("/api/sales/leads", input)),
  updateLead: (id: string, input: LeadEditInput) =>
    write(http.put<SalesLead>(`/api/sales/leads/${enc(id)}`, input)),
  moveLead: (id: string, status: LeadStatus, restore?: { stage: 0 | 1 | 2 | 3 }) =>
    write(
      http.post<SalesLead>(`/api/sales/leads/${enc(id)}/move`, {
        status,
        ...(restore ? { stage: restore.stage } : {}),
      }),
    ),
  logContact: (id: string, input: ContactInput) =>
    write(http.post<SalesLead>(`/api/sales/leads/${enc(id)}/contact`, input)),
  /** Orders the lead's course (priced by the backend) — the agent never sets the amount. */
  convertLead: (
    id: string,
    payment: "paid" | "partial" | "pending" = "paid",
    method?: PaymentMethod,
  ) =>
    write(
      http.post<SalesOrder>(`/api/sales/leads/${enc(id)}/convert`, {
        payment,
        ...(method ? { method } : {}),
      }),
    ),
  markLost: (id: string, reason: string, note: string) =>
    write(http.post<SalesLead>(`/api/sales/leads/${enc(id)}/lost`, { reason, note })),
  addCustomer: (input: CustomerInput & { method?: PaymentMethod | undefined }) =>
    write(
      http.post<SalesLead & { customerId: string; orderId: string | null }>(
        "/api/sales/customers",
        input,
      ),
    ),
  customers: (q: CustomersQuery) =>
    http.get<CustomersResult>("/api/sales/customers", {
      q: q.q || undefined,
      course: all(q.course),
      status: all(q.status),
      type: all(q.type),
      page: q.page,
      page_size: q.pageSize,
      ...dateQuery(q.date),
    }),
  customer: (id: string) => http.get<CustomerDetail>(`/api/sales/customers/${enc(id)}`),
  updateCustomer: (leadId: string, input: CustomerEditInput) =>
    write(http.put<SalesLead>(`/api/sales/customers/${enc(leadId)}`, input)),
  orders: (q: OrdersQuery) =>
    http.get<OrdersResult>("/api/sales/orders", {
      q: q.q || undefined,
      course: all(q.course),
      payment: all(q.payment),
      page: q.page,
      page_size: q.pageSize,
      ...dateQuery(q.date),
    }),
  order: (id: string) => http.get<OrderDetail>(`/api/sales/orders/${enc(id)}`),
  orderParties: () => http.get<OrderPartyOption[]>("/api/sales/orders/parties"),
  createOrder: (input: OrderInput & { idempotencyKey?: string | undefined }) =>
    write(http.post<SalesOrder>("/api/sales/orders", input)),
  /** Records the balance as a payment awaiting TST's verification. */
  markPaid: (orderId: string) =>
    write(http.post<SalesOrder>(`/api/sales/orders/${enc(orderId)}/mark-paid`, {})),
  enroll: (leadId: string, input: EnrollInput & { method?: PaymentMethod | undefined }) =>
    write(http.post<EnrollmentRow>(`/api/sales/customers/${enc(leadId)}/enroll`, input)),
  enrollments: (q: EnrollmentsQuery) =>
    http.get<EnrollmentsResult>("/api/sales/enrollments", {
      q: q.q || undefined,
      course: all(q.course),
      status: all(q.status),
      page: q.page,
      page_size: q.pageSize,
      ...dateQuery(q.date),
    }),
  enrollment: (id: string) => http.get<EnrollmentDetail>(`/api/sales/enrollments/${enc(id)}`),
  performance: (range: PerformanceRange) =>
    http.get<SalesPerformance>("/api/sales/performance", rangeQuery(range)),
  targets: () => http.get<SalesTargets>("/api/sales/targets"),
  commissions: (q: CommissionsQuery) =>
    http.get<CommissionsResult>("/api/sales/commissions", {
      q: q.q || undefined,
      status: all(q.status),
      stage: all(q.stage),
      page: q.page,
      page_size: q.pageSize,
      ...dateQuery(q.date),
    }),
  commission: (id: string) => http.get<CommissionDetail>(`/api/sales/commissions/${enc(id)}`),
  wallet: () => http.get<WalletSummary>("/api/sales/wallet"),
  payouts: () => http.get<PayoutsResult>("/api/sales/payouts"),
  payout: (id: string) => http.get<PayoutDetail>(`/api/sales/payouts/${enc(id)}`),
  requestPayout: (input: PayoutInput & { idempotencyKey?: string | undefined }) =>
    write(
      http.post<{
        id: string;
        amount: number;
        method: { label: string; detail: string; eta: string };
        eta: string;
        duplicate: boolean;
      }>("/api/sales/payouts", {
        amount: input.amount,
        method: input.method,
        notes: input.note,
        note: input.note,
        idempotencyKey: input.idempotencyKey,
      }),
    ),
  cancelPayout: (id: string) =>
    write(http.post<{ id: string; amount: number }>(`/api/sales/payouts/${enc(id)}/cancel`, {})),
  recordFollowUp: (input: FollowUpInput) =>
    write(http.post<FollowUp>("/api/sales/follow-ups", input)),
  completeFollowUp: (id: string) =>
    write(http.post<FollowUp>(`/api/sales/follow-ups/${enc(id)}/complete`, {})),
  profile: () => http.get<SalesAgentProfile>("/api/sales/profile"),
  updateProfile: (input: ProfileUpdate) =>
    write(http.put<SalesAgentProfile>("/api/sales/profile", input)),
  /** Changes the real password (POST /api/auth/change-password). */
  changePassword: (input: { current: string; next: string; confirm: string }) =>
    portalPassword.change(input, (f, m) => new SalesFieldError(f, m)).then(() => true),
  revokeSessions: (ids: string[] | "others") =>
    write(http.post<{ revoked: number }>("/api/sales/profile/sessions/revoke", { ids })).then(
      (r) => r.revoked,
    ),
};

export function formatPkr(n: number) {
  return `PKR ${Math.round(n).toLocaleString("en-US")}`;
}
