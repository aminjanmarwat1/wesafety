/**
 * Analytics and dashboard widgets — computed by the Core PHP API (AnalyticsService /
 * DashboardService). Comparisons, buckets and money totals all come from the server.
 */
import type { DashboardRange } from "@/services/adminDashboardApi";
import { http } from "./client";
import type { Trend } from "./reports";

// ---------------------------------------------------------------------------
// Analytics page
// ---------------------------------------------------------------------------

export type PeriodPreset = "7d" | "30d" | "90d" | "6m" | "12m" | "month" | "year" | "custom";
export type CompareMode = "previous" | "last_year" | "none";
export type Channel = "all" | "direct" | "affiliate" | "sales_agent";
export type MetricFormat = "currency" | "number" | "percent";
export type Granularity = "day" | "week" | "month";

export const PERIOD_PRESETS: Exclude<PeriodPreset, "custom">[] = [
  "7d",
  "30d",
  "90d",
  "6m",
  "12m",
  "month",
  "year",
];

export interface AnalyticsFilters {
  period: { preset: PeriodPreset; from?: string | undefined; to?: string | undefined };
  compare: CompareMode;
  courseId: string | "all";
  affiliateId: string | "all";
  agentId: string | "all";
  channel: Channel;
}

export interface Metric {
  label: string;
  value: number;
  previous: number | null;
  /** Percent change; null without a comparison or when the previous value was 0. */
  change: number | null;
  changePercent: number | null;
  delta: number | null;
  trend: Trend;
  format: MetricFormat;
  hint: string;
  /** Up is bad (e.g. refund rate). */
  invert?: boolean;
}

export interface ComparePoint {
  label: string;
  current: number;
  previous: number | null;
  [extra: string]: number | string | null;
}

export interface CompareItem {
  label: string;
  id?: string;
  current: number;
  previous: number | null;
}

export interface AnalyticsResult {
  period: {
    label: string;
    previousLabel: string | null;
    granularity: Granularity;
    days: number;
    from: string | null;
    to: string | null;
    compare: CompareMode;
  };
  headline: Metric[];
  revenue: {
    metrics: Metric[];
    trend: ComparePoint[];
    byChannel: CompareItem[];
    byCourse: CompareItem[];
  };
  students: {
    metrics: Metric[];
    growth: (ComparePoint & { total: number })[];
    bySource: CompareItem[];
  };
  courses: {
    metrics: Metric[];
    enrollments: ComparePoint[];
    performance: {
      id: string;
      course: string;
      revenue: number;
      previousRevenue: number | null;
      enrollments: number;
      completionRate: number;
      orders: number;
    }[];
  };
  orders: {
    metrics: Metric[];
    trend: ComparePoint[];
    statusMix: CompareItem[];
    byMethod: CompareItem[];
  };
  affiliates: {
    metrics: Metric[];
    funnel: { stage: string; current: number; previous: number | null }[];
    conversion: (ComparePoint & { clicks: number; orders: number })[];
    top: {
      id: string;
      name: string;
      clicks: number;
      orders: number;
      conversion: number;
      revenue: number;
      previousRevenue: number | null;
    }[];
  };
  agents: {
    metrics: Metric[];
    trend: ComparePoint[];
    performance: {
      id: string;
      name: string;
      revenue: number;
      previousRevenue: number | null;
      target: number;
      attainment: number;
      deals: number;
      leads: number;
      winRate: number;
    }[];
  };
  commissions: {
    metrics: Metric[];
    trend: (ComparePoint & { affiliate: number; agent: number })[];
    byStatus: CompareItem[];
  };
}

export interface AnalyticsOptions {
  courses: { id: string; label: string }[];
  affiliates: { id: string; label: string }[];
  agents: { id: string; label: string }[];
}

// ---------------------------------------------------------------------------
// Admin dashboard
// ---------------------------------------------------------------------------

export interface Kpi {
  value: number;
  /** Percent change vs the previous period of the same length (null when not comparable). */
  change?: number | null | undefined;
  hint: string;
}

export interface TrendPoint {
  label: string;
  registrations: number;
  enrollments: number;
  completions: number;
  revenue: number;
  orders: number;
  clicks: number;
  signups: number;
  conversions: number;
}

export type TaskPriority = "high" | "medium" | "low";
export type TaskType = "enrollment" | "payment" | "affiliate" | "payout";
export type ActivityKind = "registration" | "enrollment" | "payment" | "completion" | "login";

export interface RecentOrder {
  id: string;
  student: string;
  course: string;
  amount: number;
  status: string;
  paymentStatus: string;
  minutesAgo: number;
}

export interface RecentEnrollment {
  id: string;
  student: string;
  course: string;
  intake: string;
  status: string;
  minutesAgo: number;
}

export interface StudentActivity {
  id: string;
  student: string;
  kind: ActivityKind;
  description: string;
  minutesAgo: number;
}

export interface TopCourse {
  id: string;
  title: string;
  category: string;
  enrollments: number;
  revenue: number;
  completionRate: number;
}

export interface TopAffiliate {
  id: string;
  name: string;
  code: string;
  tier: string;
  conversions: number;
  conversionRate: number;
  revenue: number;
  commissionEarned?: number;
}

export interface PendingTask {
  id: string;
  title: string;
  detail: string;
  type: TaskType;
  priority: TaskPriority;
  dueLabel: string;
  link: { to: "enrollment" | "order" | "affiliate" | "payout"; id: string };
}

export interface TodaySummary {
  registrations: number;
  orders: number;
  revenue: number;
  enrollmentsApproved: number;
  paymentsToVerify: number;
  refunds: number;
}

export interface AdminDashboardOverview {
  rangeLabel: string;
  generatedAt: string;
  kpis: {
    totalStudents: Kpi;
    activeStudents: Kpi;
    newStudents: Kpi;
    activeCourses: Kpi;
    ordersToday: Kpi;
    pendingEnrollments: Kpi;
    affiliateConversions: Kpi;
    pendingTasks: Kpi;
  };
  trend: TrendPoint[];
  recentOrders: RecentOrder[];
  recentEnrollments: RecentEnrollment[];
  recentActivity: StudentActivity[];
  topCourses: TopCourse[];
  topAffiliates: TopAffiliate[];
  pendingTasks: PendingTask[];
  today: TodaySummary;
}

// ---------------------------------------------------------------------------
// Super Admin dashboard (overview tab)
// ---------------------------------------------------------------------------

export type RevenuePoint = { month: string; revenue: number; commission: number; orders: number };
export type ChannelSlice = { name: string; value: number; amount?: number };

export interface DashboardOverview {
  summary: {
    totalRevenue: number;
    revenueChange: number | null;
    totalOrders: number;
    ordersChange: number | null;
    activeAffiliates: number;
    /** Affiliates approved this month. */
    affiliatesChange: number;
  };
  revenueSeries: RevenuePoint[];
  channelMix: ChannelSlice[];
  recentOrders: {
    id: string;
    student: string;
    course: string;
    amount: number;
    commission: number;
    status: string;
  }[];
  topAffiliates: (TopAffiliate & { commissionEarned: number })[];
  topCourses: TopCourse[];
  recentActivity: { id: string; actor: string; action: string; time: string }[];
}

export interface TimeSeries {
  metric: string;
  format: "currency" | "number";
  granularity: Granularity;
  points: { label: string; from: string; to: string; value: number }[];
  total: number;
}

function analyticsQuery(f: AnalyticsFilters) {
  const pick = (v: string) => (v !== "all" ? v : undefined);
  return {
    period: f.period.preset,
    from: f.period.preset === "custom" ? f.period.from : undefined,
    to: f.period.preset === "custom" ? f.period.to : undefined,
    compare: f.compare,
    course: pick(f.courseId),
    affiliate: pick(f.affiliateId),
    agent: pick(f.agentId),
    channel: pick(f.channel),
  };
}

export const analyticsApi = {
  options: () => http.get<AnalyticsOptions>("/api/analytics/options"),
  analytics: (filters: AnalyticsFilters) =>
    http.get<AnalyticsResult>("/api/analytics", analyticsQuery(filters)),
  timeseries: (metric: string, filters: AnalyticsFilters, granularity?: Granularity) =>
    http.get<TimeSeries>("/api/analytics/timeseries", {
      ...analyticsQuery(filters),
      metric,
      granularity,
    }),
  dashboard: (range: DashboardRange) =>
    http.get<AdminDashboardOverview>("/api/analytics/dashboard", {
      range: range.preset,
      from: range.preset === "custom" ? range.from : undefined,
      to: range.preset === "custom" ? range.to : undefined,
    }),
  overview: () => http.get<DashboardOverview>("/api/analytics/overview"),
};
