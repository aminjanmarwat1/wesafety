import { formatCurrency, formatNumber } from "@/lib/format";
import type { TargetMetric, TargetStatus } from "@/api/sales";

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

export const TARGET_TABS: { value: TargetMetric; label: string }[] = [
  { value: "revenue", label: "Revenue" },
  { value: "orders", label: "Orders" },
  { value: "customers", label: "Customers" },
  { value: "conversions", label: "Conversions" },
];

export const METRIC: Record<
  TargetMetric,
  { title: string; short: string; unit: string; required: string; average: string }
> = {
  revenue: {
    title: "Monthly Revenue Target",
    short: "Revenue",
    unit: "revenue",
    required: "Required Daily Revenue",
    average: "Your daily average",
  },
  orders: {
    title: "Monthly Orders Target",
    short: "Orders",
    unit: "orders",
    required: "Required Daily Orders",
    average: "Orders per day so far",
  },
  customers: {
    title: "New Customers Target",
    short: "Customers",
    unit: "new customers",
    required: "Required Daily Customers",
    average: "New customers per day so far",
  },
  conversions: {
    title: "Conversion Rate Target",
    short: "Conversions",
    unit: "conversion rate",
    required: "More Conversions Needed",
    average: "Current conversion rate",
  },
};

export const TARGET_STATUS: Record<TargetStatus, { label: string; tone: Tone }> = {
  on_track: { label: "On Track", tone: "info" },
  at_risk: { label: "At Risk", tone: "warning" },
  achieved: { label: "Achieved", tone: "success" },
  missed: { label: "Missed", tone: "danger" },
};

/** Revenue in PKR, the conversion rate in %, everything else as a count. */
export function formatMetric(metric: TargetMetric, value: number) {
  if (metric === "revenue") return formatCurrency(value);
  if (metric === "conversions") return `${value.toFixed(1)}%`;
  return formatNumber(Number.isInteger(value) ? value : Math.round(value * 10) / 10);
}
