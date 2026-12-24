/**
 * Sales agents for staff (/api/sales-agents*, /api/sales-leads*): the roster, an agent's profile
 * with their real leads, customers (students), orders and sales commissions, the team report and
 * the commission overview. A sales agent is a Team user with the sales_agent role. Metrics,
 * attainment and commission are computed by the backend from orders, leads and commissions.
 */
import type { LeadSource, LeadStatus } from "./sales";
import { ApiError, http } from "./client";

export type SalesAgentStatus = "active" | "on_leave" | "inactive";
export type AgentPeriod = "month" | "last_month" | "90d" | "12m" | "all";
export type AgentSortKey =
  "name" | "leads" | "sales" | "revenue" | "commission" | "target" | "attainment";
/** The pipeline status of a lead (same stages as the Sales Agent portal). */
export type LeadStage = LeadStatus;
export type { LeadSource };
/** Sales commission status in the admin's words (approved = available in the agent's wallet). */
export type AgentCommissionStatus = "pending" | "approved" | "paid" | "rejected" | "reversed";

export interface SalesAgentEvent {
  id: string;
  at: string;
  kind: "joined" | "created" | "status" | "target" | "rate";
  text: string;
  actor: string;
}

export interface SalesAgent {
  /** Agent code, e.g. AGT-0003. */
  id: string;
  name: string;
  email: string;
  phone: string;
  region: string;
  /** This month's revenue target in PKR (0 = none set). */
  monthlyTarget: number;
  /** Commission % on sales recorded from now on. */
  commissionRate: number;
  status: SalesAgentStatus;
  joinedAt: string;
  leftAt: string | null;
  leadsPerWeek: number;
  photo?: string | null | undefined;
  hasPayoutDetails?: boolean | undefined;
  events: SalesAgentEvent[];
}

export interface AgentMetrics {
  leads: number;
  customers: number;
  sales: number;
  revenue: number;
  commission: number;
  target: number;
  /** Revenue ÷ target, as a percentage. */
  attainment: number;
  /** Converted leads ÷ leads, as a percentage. */
  conversion: number;
}

export interface AgentRow extends AgentMetrics {
  id: string;
  name: string;
  email: string;
  region: string;
  status: SalesAgentStatus;
  commissionRate: number;
  monthlyTarget: number;
}

export interface AgentListQuery {
  search: string;
  status: SalesAgentStatus | "all";
  region: string | "all";
  period: AgentPeriod;
  sort: AgentSortKey;
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
}

export interface AgentPermissions {
  create: boolean;
  edit: boolean;
  assignLeads: boolean;
  maxRate: number;
}

export interface AgentListResult {
  items: AgentRow[];
  total: number;
  page: number;
  pageCount: number;
  regions: string[];
  stats: {
    total: number;
    active: number;
    onLeave: number;
    topPerformers: { id: string; name: string; attainment: number }[];
    revenue: number;
    sales: number;
  };
  can: AgentPermissions;
}

export interface Lead {
  id: string;
  agentId: string;
  name: string;
  company: string | null;
  email: string;
  phone: string;
  courseId: string | null;
  courseTitle?: string | null | undefined;
  value: number;
  source: string;
  stage: LeadStage;
  createdAt: string;
  updatedAt: string;
  /** Student number once converted. */
  studentId: string | null;
  notes: string;
}

export interface AgentCustomer {
  id: string;
  name: string;
  email: string;
  joinedAt: string;
  orders: number;
  revenue: number;
  status: string;
}

export interface AgentCommission {
  id?: string | undefined;
  orderId: string;
  customerId: string;
  customerName: string;
  courseTitle: string;
  orderAmount: number;
  rate: number;
  amount: number;
  status: AgentCommissionStatus;
  earnedAt: string;
  /** When it becomes (or became) available in the agent's wallet. */
  payrollAt: string;
}

export interface MonthPoint {
  label: string;
  month: string;
  revenue: number;
  target: number;
  sales: number;
  leads: number;
  commission: number;
}

export interface AgentActivityItem {
  id: string;
  at: string;
  kind: "account" | "lead" | "call" | "meeting" | "sale" | "admin";
  text: string;
  actor: string;
}

export interface CommissionSummary {
  earned: number;
  onHold: number;
  payable: number;
  paid: number;
  reversed: number;
}

export interface AgentOrder {
  id: string;
  studentId: string;
  studentName: string;
  courseTitle: string;
  amount: number;
  refundAmount: number;
  status: "paid" | "partially_refunded" | "refunded" | "cancelled" | "pending";
  createdAt: string;
  paidAt: string | null;
  method: string;
}

export interface AgentProfile {
  agent: SalesAgent;
  month: AgentMetrics;
  lastMonth: AgentMetrics;
  quarter: AgentMetrics;
  lifetime: AgentMetrics;
  rank: number | null;
  leads: Lead[];
  customers: AgentCustomer[];
  orders: AgentOrder[];
  commissions: AgentCommission[];
  commissionSummary: CommissionSummary;
  months: MonthPoint[];
  activity: AgentActivityItem[];
  topCourses: { title: string; sales: number; revenue: number }[];
  wallet: {
    id: string;
    status: string;
    available: number;
    pending: number;
    reserved: number;
    paid: number;
    owed: number;
    reconciliation: { ok: boolean; issues: string[] };
  } | null;
  payout: {
    method: string | null;
    methodLabel: string | null;
    bank: string | null;
    accountTitle: string | null;
    account: string | null;
  };
  can: AgentPermissions;
}

export interface TeamReport {
  period: AgentPeriod;
  totals: AgentMetrics & { avgDeal: number };
  previous: AgentMetrics | null;
  months: MonthPoint[];
  leaderboard: AgentRow[];
  pipeline: { stage: LeadStage; count: number; value: number }[];
  topCourses: { title: string; sales: number; revenue: number }[];
}

export interface CommissionOverviewQuery {
  search: string;
  agentId: string | "all";
  status: AgentCommissionStatus | "all";
  page: number;
  pageSize: number;
}

export interface CommissionOverview {
  summary: CommissionSummary & { thisMonth: number };
  agents: {
    id: string;
    name: string;
    status: SalesAgentStatus;
    rate: number;
    sales: number;
    earned: number;
    onHold: number;
    payable: number;
    paid: number;
  }[];
  items: (AgentCommission & { agentId: string; agentName: string })[];
  total: number;
  page: number;
  pageCount: number;
  nextPayroll: string | null;
  validationDays: number;
}

export interface AgentOptions {
  regions: string[];
  courses: { id: string; title: string; price: number; days: number }[];
  sources: LeadSource[];
  statuses: LeadStage[];
  defaultRate: number;
  minRate: number;
  maxRate: number;
  minTarget: number;
  maxTarget: number;
  payoutMethods: { value: string; label: string }[];
  can: AgentPermissions;
}

export interface AgentInput {
  name: string;
  email: string;
  phone: string;
  region: string;
  target: string;
  rate: string;
  status: SalesAgentStatus;
  /** Temporary password (they set their own at first sign-in). */
  password: string;
}

export interface LeadInput {
  name: string;
  company: string;
  email: string;
  phone: string;
  courseId: string;
  seats: string;
  source: LeadSource;
  notes: string;
}

export interface PayoutDetailsInput {
  method: string;
  bank: string;
  accountTitle: string;
  account: string;
}

// ---------------------------------------------------------------------------
// Constants & form helpers
// ---------------------------------------------------------------------------

export const AGENT_PERIODS: { id: AgentPeriod; label: string }[] = [
  { id: "month", label: "This month" },
  { id: "last_month", label: "Last month" },
  { id: "90d", label: "Last 90 days" },
  { id: "12m", label: "Last 12 months" },
  { id: "all", label: "All time" },
];
export const LEAD_STAGES: LeadStage[] = [
  "new",
  "contacted",
  "interested",
  "follow_up",
  "qualified",
  "converted",
  "lost",
];
export const OPEN_STAGES: LeadStage[] = [
  "new",
  "contacted",
  "interested",
  "follow_up",
  "qualified",
];
export const LEAD_SOURCES: LeadSource[] = [
  "Website",
  "Referral",
  "Facebook",
  "WhatsApp",
  "Phone",
  "Walk-in",
  "Other",
];
export const REGIONS = [
  "Lahore",
  "Karachi",
  "Islamabad",
  "Rawalpindi",
  "Faisalabad",
  "Multan",
  "Peshawar",
  "Dubai",
];
export const MIN_TARGET = 10_000;
export const MAX_TARGET = 5_000_000;
export const DEFAULT_AGENT_RATE = 5;
/** Admins can set an agent's rate up to this; higher rates need a Super Admin. */
export const ADMIN_MAX_AGENT_RATE = 10;
export const MIN_AGENT_RATE = 1;

/** A field the API (or the form) rejected — forms focus `field`. */
export class FieldError extends Error {
  readonly field: string;
  constructor(field: string, message: string) {
    super(message);
    this.field = field;
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+?[0-9][0-9\s-]{8,17}$/;

export function parseNumber(value: string) {
  const cleaned = value.replace(/[,\s]/g, "");
  const n = Number(cleaned);
  return cleaned === "" || Number.isNaN(n) ? null : n;
}

/** Quick checks before sending (the API validates everything again). */
export function validateAgentInput(
  input: AgentInput,
  maxRate = ADMIN_MAX_AGENT_RATE,
  /** The server's current minimum password length (usePasswordPolicy). */
  minPasswordLength = 10,
): Partial<Record<keyof AgentInput, string>> {
  const errors: Partial<Record<keyof AgentInput, string>> = {};
  if (input.name.trim().length < 2) errors.name = "Enter the agent's full name.";
  if (!input.email.trim()) errors.email = "Enter an email address.";
  else if (!EMAIL.test(input.email.trim())) errors.email = "Enter a valid email address.";
  if (!input.phone.trim()) errors.phone = "Enter a phone number.";
  else if (!PHONE.test(input.phone.trim()))
    errors.phone = "Enter a valid phone number, e.g. +92 300 1234567.";
  if (!input.region) errors.region = "Choose a region.";
  const target = parseNumber(input.target);
  if (target === null) errors.target = "Enter a monthly target.";
  else if (target < MIN_TARGET)
    errors.target = `The target must be at least PKR ${MIN_TARGET.toLocaleString("en-US")}.`;
  else if (target > MAX_TARGET)
    errors.target = `The target can be at most PKR ${MAX_TARGET.toLocaleString("en-US")}.`;
  const rate = parseNumber(input.rate);
  if (rate === null) errors.rate = "Enter a commission rate.";
  else if (rate > maxRate)
    errors.rate =
      maxRate === ADMIN_MAX_AGENT_RATE
        ? `Rates above ${ADMIN_MAX_AGENT_RATE}% need Super Admin approval.`
        : `The rate can be at most ${maxRate}%.`;
  else if (rate < MIN_AGENT_RATE) errors.rate = `The rate must be at least ${MIN_AGENT_RATE}%.`;
  else if (Math.round(rate * 2) !== rate * 2) errors.rate = "Use whole or half percentages.";
  if (input.password.length < minPasswordLength)
    errors.password = `Set a temporary password (at least ${minPasswordLength} characters).`;
  return errors;
}

export function validateLeadInput(input: LeadInput): Partial<Record<keyof LeadInput, string>> {
  const errors: Partial<Record<keyof LeadInput, string>> = {};
  if (input.name.trim().length < 2) errors.name = "Enter the contact's name.";
  if (!input.email.trim() && !input.phone.trim()) errors.phone = "Add a phone number or an email.";
  if (input.email.trim() && !EMAIL.test(input.email.trim()))
    errors.email = "Enter a valid email address.";
  if (input.phone.trim() && !PHONE.test(input.phone.trim()))
    errors.phone = "Enter a valid phone number.";
  const seats = parseNumber(input.seats);
  if (seats === null || seats < 1 || !Number.isInteger(seats))
    errors.seats = "Enter the number of seats.";
  else if (seats > 200) errors.seats = "For more than 200 seats, contact a Super Admin.";
  return errors;
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

const enc = encodeURIComponent;

/** Writes: a 422 becomes a FieldError on its first field. */
async function write<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (e) {
    if (e instanceof ApiError && e.status === 422) {
      const first = e.firstField;
      throw new FieldError(first ? first[0] : "form", first ? first[1] : e.message);
    }
    throw e;
  }
}

export const salesAgentsApi = {
  list: (q: AgentListQuery) =>
    http.get<AgentListResult>("/api/sales-agents", {
      search: q.search || undefined,
      status: q.status === "all" ? undefined : q.status,
      region: q.region === "all" ? undefined : q.region,
      period: q.period,
      sort: q.sort,
      dir: q.dir,
      page: q.page,
      page_size: q.pageSize,
    }),
  exportRows: (q: AgentListQuery) =>
    salesAgentsApi.list({ ...q, page: 1, pageSize: 100 }).then((r) => r.items),
  get: (id: string) => http.get<AgentProfile>(`/api/sales-agents/${enc(id)}`),
  team: (period: AgentPeriod) => http.get<TeamReport>("/api/sales-agents/team", { period }),
  commissions: (q: CommissionOverviewQuery) =>
    http.get<CommissionOverview>("/api/sales-agents/commissions", {
      search: q.search || undefined,
      agent: q.agentId === "all" ? undefined : q.agentId,
      status: q.status === "all" ? undefined : q.status,
      page: q.page,
      page_size: q.pageSize,
    }),
  options: () => http.get<AgentOptions>("/api/sales-agents/options"),
  create: (input: AgentInput) =>
    write(
      http.post<SalesAgent>("/api/sales-agents", {
        ...input,
        target: parseNumber(input.target),
        rate: parseNumber(input.rate),
      }),
    ),
  update: (id: string, input: { region?: string; phone?: string; payout?: PayoutDetailsInput }) =>
    write(http.put<SalesAgent>(`/api/sales-agents/${enc(id)}`, input)),
  setStatus: (id: string, status: SalesAgentStatus) =>
    write(http.post<SalesAgent>(`/api/sales-agents/${enc(id)}/status`, { status })),
  setTarget: (id: string, target: number) =>
    write(http.post<SalesAgent>(`/api/sales-agents/${enc(id)}/target`, { target })),
  setRate: (id: string, rate: number) =>
    write(http.post<SalesAgent>(`/api/sales-agents/${enc(id)}/rate`, { rate })),
  addLead: (id: string, input: LeadInput) =>
    write(
      http.post<Lead>(`/api/sales-agents/${enc(id)}/leads`, {
        ...input,
        seats: parseNumber(input.seats) ?? 1,
      }),
    ),
  setLeadStage: (id: string, leadId: string, stage: LeadStage) =>
    write(
      http.post<{ lead: string; stage: LeadStage }>(
        `/api/sales-agents/${enc(id)}/leads/${enc(leadId)}/stage`,
        { stage },
      ),
    ),
  assignLead: (leadId: string, agentId: string) =>
    write(
      http.post<{ lead: string; agent: string }>(`/api/sales-leads/${enc(leadId)}/assign`, {
        agent: agentId,
      }),
    ),
};
