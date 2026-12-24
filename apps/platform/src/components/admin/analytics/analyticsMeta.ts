import {
  PERIOD_PRESETS,
  type AnalyticsFilters,
  type Channel,
  type CompareMode,
  type MetricFormat,
  type PeriodPreset,
} from "@/api/analytics";
import type { RawSearch } from "@/lib/adminSearch";
import { ISO_DAY } from "@/lib/dateRange";

export type AnalyticsSection =
  | "overview"
  | "revenue"
  | "students"
  | "courses"
  | "orders"
  | "affiliates"
  | "agents"
  | "commissions"
  | "moodle"
  | "moodle-progress";

/** TST Platform sections (both portals). */
export const SECTIONS: { id: AnalyticsSection; label: string; title: string }[] = [
  { id: "overview", label: "Overview", title: "Overview" },
  { id: "revenue", label: "Revenue", title: "Revenue Analytics" },
  { id: "students", label: "Students", title: "Student Analytics" },
  { id: "courses", label: "Courses", title: "Course Analytics" },
  { id: "orders", label: "Orders", title: "Order Analytics" },
  { id: "affiliates", label: "Affiliates", title: "Affiliate Analytics" },
  { id: "agents", label: "Sales Agents", title: "Sales Agent Analytics" },
  { id: "commissions", label: "Commissions", title: "Commission Analytics" },
];

/** Stage L3: Moodle LMS totals — a separate section, Super Admin portal only. */
export const MOODLE_SECTION: { id: AnalyticsSection; label: string; title: string } = {
  id: "moodle",
  label: "Moodle LMS",
  title: "Moodle LMS Analytics",
};

/** Stage L6: Moodle learner progress (course completion) — a separate section, Super Admin portal only. */
export const MOODLE_PROGRESS_SECTION: { id: AnalyticsSection; label: string; title: string } = {
  id: "moodle-progress",
  label: "Moodle Progress",
  title: "Moodle Progress",
};

export const PERIOD_LABEL: Record<PeriodPreset, string> = {
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  "6m": "Last 6 months",
  "12m": "Last 12 months",
  month: "This month",
  year: "This year",
  custom: "Custom range",
};

export const COMPARE_LABEL: Record<CompareMode, string> = {
  previous: "Previous period",
  last_year: "Same period last year",
  none: "No comparison",
};

export const CHANNEL_LABEL: Record<Channel, string> = {
  all: "All channels",
  direct: "Direct",
  affiliate: "Affiliate",
  sales_agent: "Sales agent",
};

export function formatMetric(value: number, format: MetricFormat) {
  if (format === "currency") return `PKR ${Math.round(value).toLocaleString("en-US")}`;
  if (format === "percent") return `${value.toFixed(1)}%`;
  return Math.round(value).toLocaleString("en-US");
}

export function compactMetric(value: number, format: MetricFormat) {
  if (format === "percent") return `${value.toFixed(value < 10 ? 1 : 0)}%`;
  const c = new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
  return format === "currency" ? `PKR ${c}` : c;
}

/** Chart colours: the current period is the brand colour, the comparison a quiet grey. */
export const CURRENT_COLOR = "var(--color-chart-1)";
export const PREVIOUS_COLOR = "var(--color-muted-foreground)";

// ---------------------------------------------------------------------------
// URL search params (shared by the Admin and Super Admin analytics routes)
// ---------------------------------------------------------------------------

export interface AnalyticsSearch {
  section?: Exclude<AnalyticsSection, "overview"> | undefined;
  period?: Exclude<PeriodPreset, "90d"> | undefined;
  from?: string | undefined;
  to?: string | undefined;
  compare?: Exclude<CompareMode, "previous"> | undefined;
  course?: string | undefined;
  affiliate?: string | undefined;
  agent?: string | undefined;
  channel?: Exclude<Channel, "all"> | undefined;
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** The section, period and filters live in the URL so views can be shared. */
export function parseAnalyticsSearch(search: RawSearch): AnalyticsSearch {
  const from =
    typeof search["from"] === "string" && ISO_DAY.test(search["from"]) ? search["from"] : undefined;
  const to =
    typeof search["to"] === "string" && ISO_DAY.test(search["to"]) ? search["to"] : undefined;
  const customOk = search["period"] === "custom" && from && to && from <= to;
  const period = customOk
    ? ("custom" as const)
    : PERIOD_PRESETS.find(
        (p): p is Exclude<PeriodPreset, "90d" | "custom"> => p === search["period"] && p !== "90d",
      );
  return {
    section: [...SECTIONS, MOODLE_SECTION, MOODLE_PROGRESS_SECTION].map((s) => s.id).find(
      (s): s is Exclude<AnalyticsSection, "overview"> =>
        s === search["section"] && s !== "overview",
    ),
    period,
    from: customOk ? from : undefined,
    to: customOk ? to : undefined,
    compare:
      search["compare"] === "last_year" || search["compare"] === "none"
        ? search["compare"]
        : undefined,
    course: str(search["course"]),
    affiliate: str(search["affiliate"]),
    agent: str(search["agent"]),
    channel:
      search["channel"] === "direct" ||
      search["channel"] === "affiliate" ||
      search["channel"] === "sales_agent"
        ? search["channel"]
        : undefined,
  };
}

export function searchToAnalyticsFilters(s: AnalyticsSearch): AnalyticsFilters {
  return {
    period: { preset: s.period ?? "90d", from: s.from, to: s.to },
    compare: s.compare ?? "previous",
    courseId: s.course ?? "all",
    affiliateId: s.affiliate ?? "all",
    agentId: s.agent ?? "all",
    channel: s.channel ?? "all",
  };
}

/** Applies a filter change to the search params (defaults are left out of the URL). */
export function patchAnalyticsSearch(
  prev: AnalyticsSearch,
  patch: Partial<AnalyticsFilters>,
): AnalyticsSearch {
  const f = { ...searchToAnalyticsFilters(prev), ...patch };
  const period = f.period.preset === "90d" ? undefined : f.period.preset;
  return {
    section: prev.section,
    period,
    from: period === "custom" ? f.period.from : undefined,
    to: period === "custom" ? f.period.to : undefined,
    compare: f.compare === "previous" ? undefined : f.compare,
    course: f.courseId === "all" ? undefined : f.courseId,
    affiliate: f.affiliateId === "all" ? undefined : f.affiliateId,
    agent: f.agentId === "all" ? undefined : f.agentId,
    channel: f.channel === "all" ? undefined : f.channel,
  };
}
