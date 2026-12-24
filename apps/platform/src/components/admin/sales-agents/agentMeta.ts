import type { AgentPeriod, LeadStage, SalesAgentStatus } from "@/api/salesAgents";

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

export const AGENT_PAGE_SIZES = [10, 25, 50] as const;

export const AGENT_STATUS_META: Record<SalesAgentStatus, { label: string; tone: Tone }> = {
  active: { label: "Active", tone: "success" },
  on_leave: { label: "On leave", tone: "warning" },
  inactive: { label: "Inactive", tone: "neutral" },
};

export const STAGE_META: Record<LeadStage, { label: string; tone: Tone; bar: string }> = {
  new: { label: "New", tone: "info", bar: "bg-sky-400" },
  contacted: { label: "Contacted", tone: "info", bar: "bg-blue-500" },
  interested: { label: "Interested", tone: "warning", bar: "bg-amber-400" },
  follow_up: { label: "Follow-up", tone: "warning", bar: "bg-amber-500" },
  qualified: { label: "Qualified", tone: "warning", bar: "bg-orange-500" },
  converted: { label: "Converted", tone: "success", bar: "bg-success" },
  lost: { label: "Lost", tone: "neutral", bar: "bg-muted-foreground/50" },
};

export const PROFILE_TABS = [
  "overview",
  "leads",
  "customers",
  "orders",
  "sales",
  "commission",
  "performance",
  "activity",
] as const;
export type AgentTab = (typeof PROFILE_TABS)[number];

export const TAB_LABELS: Record<AgentTab, string> = {
  overview: "Overview",
  leads: "Leads",
  customers: "Customers",
  orders: "Orders",
  sales: "Sales",
  commission: "Commission",
  performance: "Performance",
  activity: "Activity",
};

export const PERIOD_HINT: Record<AgentPeriod, string> = {
  month: "this month",
  last_month: "last month",
  "90d": "in the last 90 days",
  "12m": "in the last 12 months",
  all: "all time",
};

/** Colour for a target attainment %. */
export function attainmentTone(value: number) {
  return value >= 100
    ? "bg-success"
    : value >= 70
      ? "bg-primary"
      : value >= 40
        ? "bg-warning"
        : "bg-destructive";
}

export const formatPct = (value: number) => `${Math.round(value)}%`;
