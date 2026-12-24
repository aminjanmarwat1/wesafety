import type { ExportFormat, ReportFilterKey, ReportType, ValueFormat } from "@/api/reports";

export const REPORT_META: Record<
  ReportType,
  { title: string; nav: string; description: string; tint: string }
> = {
  sales: {
    title: "Sales Report",
    nav: "Sales Reports",
    description: "Revenue, orders, refunds and what's selling.",
    tint: "bg-primary-soft text-primary",
  },
  affiliates: {
    title: "Affiliate Report",
    nav: "Affiliate Reports",
    description: "Referred revenue and commission by affiliate.",
    tint: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
  },
  commissions: {
    title: "Commission Report",
    nav: "Commission Reports",
    description: "Commission earned, pending, available and paid.",
    tint: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
  },
  payouts: {
    title: "Payout Report",
    nav: "Payout Reports",
    description: "Money sent to affiliates and sales agents.",
    tint: "bg-success-soft text-success",
  },
  loyalty: {
    title: "Loyalty Report",
    nav: "Loyalty Reports",
    description: "Points issued and redeemed, and reward popularity.",
    tint: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  },
};

export const FILTER_LABEL: Record<ReportFilterKey, string> = {
  course: "Course",
  affiliate: "Affiliate",
  agent: "Sales agent",
  status: "Status",
};

export const EXPORT_META: Record<ExportFormat, { label: string; ext: string; hint: string }> = {
  csv: { label: "Export CSV", ext: "csv", hint: "Downloads now" },
  xlsx: { label: "Export Excel", ext: "xlsx", hint: "Workbook with a sheet per table" },
  pdf: { label: "Export PDF", ext: "pdf", hint: "Formatted report with the trend chart" },
};

export function formatValue(
  value: number | string | null | undefined,
  format: ValueFormat = "text",
) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "string") {
    if (format === "date") {
      const d = new Date(value);
      return Number.isNaN(d.getTime())
        ? value
        : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    }
    return value;
  }
  switch (format) {
    case "currency":
      return `PKR ${Math.round(value).toLocaleString("en-US")}`;
    case "points":
      return `${Math.round(value).toLocaleString("en-US")} pts`;
    case "percent":
      return `${value.toFixed(1)}%`;
    case "number":
      return Math.round(value).toLocaleString("en-US");
    default:
      return String(value);
  }
}

export function compactValue(value: number, format: ValueFormat) {
  const c = new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
  return format === "currency" ? `PKR ${c}` : format === "points" ? `${c} pts` : c;
}

export const reportFileName = (type: ReportType, ext: string, table?: string) =>
  `${type}-report${table ? `-${table}` : ""}-${new Date().toISOString().slice(0, 10)}.${ext}`;
