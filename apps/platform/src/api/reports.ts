/**
 * Reports — read-only, computed by the Core PHP API (ReportService) from the module tables.
 * Filters, sorting, pagination and exports all run on the server; the page only renders what
 * comes back. Sales agents and affiliates get their own records only (enforced by the API).
 */
import type { DateRangeValue } from "@/lib/dateRange";
import { download, http } from "./client";

export type ReportType = "sales" | "affiliates" | "commissions" | "payouts" | "loyalty";
export const REPORT_TYPES: ReportType[] = [
  "sales",
  "affiliates",
  "commissions",
  "payouts",
  "loyalty",
];
export type ReportFilterKey = "course" | "affiliate" | "agent" | "status";
export type ValueFormat = "currency" | "number" | "points" | "percent" | "text" | "date" | "status";
export type ExportFormat = "csv" | "xlsx" | "pdf";
export type Trend = "up" | "down" | "flat" | "new" | null;
export type LinkKind =
  | "order"
  | "affiliate"
  | "sales_agent"
  | "student"
  | "course"
  | "commission"
  | "payout"
  | "reward"
  | "redemption"
  /** Affiliate (AFF-…) or sales agent (AGT-…), by ID prefix. */
  | "partner";

export interface ReportFilters {
  date: DateRangeValue;
  courseId: string | "all";
  affiliateId: string | "all";
  agentId: string | "all";
  status: string | "all";
}

export interface ReportKpi {
  label: string;
  value: number;
  previous: number | null;
  format: ValueFormat;
  /** Percent change vs the previous period (null: no comparison, or the previous value was 0). */
  change: number | null;
  changePercent: number | null;
  /** Absolute difference vs the previous period. */
  delta: number | null;
  trend: Trend;
  hint: string;
  /** Up is bad (e.g. refunds). */
  invert?: boolean;
}

export interface ReportSeries {
  key: string;
  label: string;
  color: string;
  stack?: string;
}

export interface ReportTrend {
  title: string;
  description: string;
  format: ValueFormat;
  series: ReportSeries[];
  data: Record<string, number | string>[];
}

export interface ReportBreakdown {
  title: string;
  description: string;
  format: ValueFormat;
  items: { label: string; value: number; sub?: string }[];
}

export interface ReportColumn {
  key: string;
  label: string;
  format?: ValueFormat;
  align?: "left" | "right";
  link?: LinkKind;
  /** Row key holding the linked record's ID (defaults to `key`). */
  linkId?: string;
  /** Text shown under the value (row key). */
  sub?: string;
}

export type ReportRow = Record<string, string | number | null>;

export interface ReportTable {
  id: string;
  title: string;
  description: string;
  columns: ReportColumn[];
  /** The first page (default sort). Further pages come from `reportsApi.table`. */
  rows: ReportRow[];
  /** Default sort key. */
  sort: string;
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface ReportPage {
  items: ReportRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  sort: string;
  dir: "asc" | "desc";
}

export interface ReportResult {
  type: ReportType;
  title: string;
  period: string;
  previousPeriod: string | null;
  generatedAt: string;
  scope: "staff" | "agent" | "affiliate";
  kpis: ReportKpi[];
  trend: ReportTrend;
  breakdowns: ReportBreakdown[];
  tables: ReportTable[];
  /** Filters this report doesn't use. */
  unused: ReportFilterKey[];
}

export interface ReportOptions {
  types: ReportType[];
  scope: "staff" | "agent" | "affiliate";
  courses: { id: string; label: string }[];
  affiliates: { id: string; label: string }[];
  agents: { id: string; label: string }[];
  statuses: Record<ReportType, { id: string; label: string }[]>;
}

export interface ReportSummary {
  type: ReportType;
  title: string;
  headline: ReportKpi;
  secondary: ReportKpi;
  spark: number[];
}

export interface ExportRecord {
  id: string;
  type: ReportType;
  format: ExportFormat;
  filename: string;
  rows: number;
  period: string;
  table: string | null;
  at: string;
  by: string;
  simulated: boolean;
}

export interface ReconciliationCheck {
  id: string;
  title: string;
  description: string;
  ok: boolean;
  issues: number;
  checked?: number;
  examples: { ref: string; expected: string | number | null; actual: string | number | null }[];
}

export interface Reconciliation {
  checkedAt: string;
  ok: boolean;
  failed: number;
  totals: {
    ledgerPaid: number;
    ledgerRefunded: number;
    ordersPaid: number;
    ordersRefunded: number;
    netRevenue: number;
  };
  checks: ReconciliationCheck[];
}

export const REPORT_TITLES: Record<ReportType, string> = {
  sales: "Sales Report",
  affiliates: "Affiliate Report",
  commissions: "Commission Report",
  payouts: "Payout Report",
  loyalty: "Loyalty Report",
};

/** Filters each report ignores for staff (the report result says the same in `unused`). */
export const UNUSED_FILTERS: Record<ReportType, ReportFilterKey[]> = {
  sales: [],
  affiliates: ["agent"],
  commissions: [],
  payouts: ["course"],
  loyalty: ["course", "affiliate", "agent"],
};

/** Query params for the shared filters ("all" is left out). */
export function reportQuery(f: Partial<ReportFilters>) {
  const pick = (v: string | undefined) => (v && v !== "all" ? v : undefined);
  return {
    date: f.date && f.date.preset !== "all" ? f.date.preset : undefined,
    from: f.date?.preset === "custom" ? f.date.from : undefined,
    to: f.date?.preset === "custom" ? f.date.to : undefined,
    course: pick(f.courseId),
    affiliate: pick(f.affiliateId),
    agent: pick(f.agentId),
    status: pick(f.status),
  };
}

export const reportsApi = {
  options: () => http.get<ReportOptions>("/api/reports/options"),

  report: (type: ReportType, filters: ReportFilters) =>
    http.get<ReportResult>(`/api/reports/${type}`, reportQuery(filters)),

  /** Headline numbers for every report this user may open (status is per report, so it's left out). */
  overview: (filters: ReportFilters) =>
    http.get<ReportSummary[]>("/api/reports/overview", reportQuery({ ...filters, status: "all" })),

  table: (
    type: ReportType,
    table: string,
    filters: ReportFilters,
    page: { page: number; pageSize: number; sort: string; dir: "asc" | "desc" },
  ) =>
    http.get<ReportPage>(`/api/reports/${type}/tables/${table}`, {
      ...reportQuery(filters),
      ...page,
    }),

  /** Downloads the whole report (every table row) in the chosen format. */
  exportReport: (type: ReportType, filters: ReportFilters, format: ExportFormat) =>
    download(`/api/reports/${type}/export`, { ...reportQuery(filters), format }),

  exportTable: (type: ReportType, table: string, filters: ReportFilters, format: ExportFormat) =>
    download(`/api/reports/${type}/tables/${table}/export`, { ...reportQuery(filters), format }),

  recentExports: () => http.get<ExportRecord[]>("/api/reports/exports"),

  reconciliation: () => http.get<Reconciliation>("/api/reports/reconciliation"),
};
