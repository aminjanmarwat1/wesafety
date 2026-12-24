import { useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  BadgeCheck,
  Briefcase,
  CalendarClock,
  CircleDollarSign,
  Clock,
  Handshake,
  Phone,
  Plus,
  Search,
  Send,
  ShieldAlert,
  ShoppingBag,
  Target,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataCard } from "@/components/common/StatCard";
import { EmptyState } from "@/components/common/states";
import { StatusBadge } from "@/components/common/StatusBadge";
import { useSalesAgentMutations } from "@/hooks/useAdminSalesAgents";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

import {
  LEAD_STAGES,
  OPEN_STAGES,
  type AgentActivityItem,
  type AgentMetrics,
  type AgentProfile,
  type LeadStage,
} from "@/api/salesAgents";
import { formatRelative } from "../activity/activityMeta";
import { MiniStat, ToneBadge } from "../affiliates/AffiliateBits";
import { COMMISSION_STATUS } from "../affiliates/affiliateMeta";
import { AdminPagination } from "../common/AdminPagination";
import { formatDay } from "../students/studentMeta";
import { AttainmentBar, StageBadge, TargetChart } from "./AgentBits";
import { STAGE_META, formatPct } from "./agentMeta";
import type { AgentAction } from "./useAgentActions";

const PAGE_SIZES = [10, 25, 50] as const;
const td = "px-4 py-3 first:pl-5 last:pr-5";

function Th({ children, right }: { children: ReactNode; right?: boolean }) {
  return (
    <th
      scope="col"
      className={cn(
        "whitespace-nowrap px-4 py-3 font-semibold first:pl-5 last:pr-5",
        right ? "text-right" : "text-left",
      )}
    >
      {children}
    </th>
  );
}

function TableShell({
  minWidth,
  head,
  children,
}: {
  minWidth: number;
  head: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="relative overflow-x-auto scrollbar-slim">
      <table className="w-full text-sm" style={{ minWidth }}>
        <thead>
          <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
            {head}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function usePaged<T>(items: T[], resetKey: string) {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState<number>(PAGE_SIZES[0]);
  const [key, setKey] = useState(resetKey);
  if (key !== resetKey) {
    setKey(resetKey);
    setPage(1);
  }
  const pageCount = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(page, pageCount);
  return {
    rows: items.slice((current - 1) * size, current * size),
    pagination:
      items.length > PAGE_SIZES[0] ? (
        <div className="border-t border-border px-5 py-3">
          <AdminPagination
            label="Table pagination"
            page={current}
            pageCount={pageCount}
            pageSize={size}
            pageSizes={PAGE_SIZES}
            total={items.length}
            onPageChange={setPage}
            onPageSizeChange={(next) => {
              setSize(next);
              setPage(1);
            }}
          />
        </div>
      ) : null,
  };
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-medium text-foreground">{children || "—"}</dd>
    </div>
  );
}

function daysLeftInMonth() {
  const now = new Date();
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
  return Math.max(0, Math.ceil((end - now.getTime()) / 86_400_000));
}

// --- Overview ------------------------------------------------------------------------

export function OverviewTab({
  profile,
  onAction,
  onTab,
}: {
  profile: AgentProfile;
  onAction: (action: AgentAction) => void;
  onTab: (tab: "leads" | "sales") => void;
}) {
  const { agent, month, lastMonth, quarter, lifetime, leads, orders } = profile;
  const open = leads.filter((l) => OPEN_STAGES.includes(l.stage));
  const recent = orders.filter((o) => o.paidAt).slice(0, 5);
  const periods: { label: string; m: AgentMetrics }[] = [
    { label: "Last month", m: lastMonth },
    { label: "Last 90 days", m: quarter },
    { label: "All time", m: lifetime },
  ];
  const remaining = Math.max(0, month.target - month.revenue);

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <div className="min-w-0 space-y-4 xl:col-span-2">
        <section className="rounded-xl border border-border bg-card p-5 shadow-card">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-wider text-muted-foreground">This month</p>
              <p className="tabular mt-1 text-3xl font-semibold tracking-tight">
                {formatCurrency(month.revenue)}
                <span className="ml-2 text-base font-normal text-muted-foreground">
                  of {formatCurrency(month.target)}
                </span>
              </p>
            </div>
            <p className="text-sm text-muted-foreground">
              {month.revenue >= month.target
                ? "Target reached 🎯"
                : `${formatCurrency(remaining, { compact: true })} to go · ${daysLeftInMonth()} days left`}
            </p>
          </div>
          <div className="mt-4">
            <AttainmentBar
              value={month.attainment}
              label="This month's target progress"
              size="lg"
            />
          </div>
          <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-border pt-4 sm:grid-cols-4">
            <Detail label="Sales">{formatNumber(month.sales)}</Detail>
            <Detail label="New leads">{formatNumber(month.leads)}</Detail>
            <Detail label="New customers">{formatNumber(month.customers)}</Detail>
            <Detail label="Commission">{formatCurrency(month.commission)}</Detail>
          </dl>
        </section>

        <DataCard title="Track record" padded={false}>
          <TableShell
            minWidth={560}
            head={
              <>
                <Th>Period</Th>
                <Th right>Sales</Th>
                <Th right>Revenue</Th>
                <Th right>Target</Th>
                <Th>Attainment</Th>
              </>
            }
          >
            {periods.map(({ label, m }) => (
              <tr key={label} className="border-b border-border/70 last:border-0">
                <td className={cn(td, "font-medium")}>{label}</td>
                <td className={cn(td, "tabular text-right")}>{formatNumber(m.sales)}</td>
                <td className={cn(td, "tabular text-right font-medium")}>
                  {formatCurrency(m.revenue, { compact: true })}
                </td>
                <td className={cn(td, "tabular text-right text-muted-foreground")}>
                  {m.target ? formatCurrency(m.target, { compact: true }) : "—"}
                </td>
                <td className={cn(td, "w-44")}>
                  {m.target ? (
                    <AttainmentBar value={m.attainment} label={`${label} attainment`} />
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
          </TableShell>
        </DataCard>

        <DataCard
          title="Recent sales"
          padded={false}
          actions={
            <Button size="sm" variant="ghost" onClick={() => onTab("sales")}>
              View all
            </Button>
          }
        >
          {recent.length === 0 ? (
            <EmptyState
              icon={<ShoppingBag className="size-5" />}
              title="No sales yet"
              description="Paid orders this agent closes appear here."
            />
          ) : (
            <ul className="divide-y divide-border">
              {recent.map((o) => (
                <li key={o.id} className="flex items-center gap-3 px-5 py-3">
                  <span className="min-w-0 flex-1">
                    <Link
                      to="/admin/students/$id"
                      params={{ id: o.studentId }}
                      className="block truncate text-sm font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
                    >
                      {o.studentName}
                    </Link>
                    <span className="block truncate text-xs text-muted-foreground">
                      {o.courseTitle} · {formatDay(o.paidAt!)}
                    </span>
                  </span>
                  <span className="tabular text-sm font-semibold">{formatCurrency(o.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </DataCard>
      </div>

      <div className="min-w-0 space-y-4">
        <DataCard title="Details">
          <dl className="space-y-3">
            <Detail label="Email">{agent.email}</Detail>
            <Detail label="Phone">{agent.phone}</Detail>
            <Detail label="Region">{agent.region}</Detail>
            <Detail label="Monthly target">
              <span className="flex items-center justify-between gap-2">
                {formatCurrency(agent.monthlyTarget)}
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  onClick={() => onAction("target")}
                >
                  Change
                </Button>
              </span>
            </Detail>
            <Detail label="Commission rate">
              <span className="flex items-center justify-between gap-2">
                {agent.commissionRate}%
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  onClick={() => onAction("rate")}
                >
                  Change
                </Button>
              </span>
            </Detail>
            <Detail label="Joined">{formatDay(agent.joinedAt)}</Detail>
            {profile.rank ? <Detail label="Team rank (90 days)">#{profile.rank}</Detail> : null}
          </dl>
        </DataCard>

        <DataCard
          title="Open pipeline"
          description={`${open.length} leads · ${formatCurrency(
            open.reduce((s, l) => s + l.value, 0),
            { compact: true },
          )}`}
          actions={
            <Button size="sm" variant="ghost" onClick={() => onTab("leads")}>
              Leads
            </Button>
          }
        >
          <ul className="space-y-2.5">
            {OPEN_STAGES.map((stage) => {
              const count = open.filter((l) => l.stage === stage).length;
              return (
                <li key={stage} className="flex items-center gap-3 text-sm">
                  <span className="w-20 shrink-0 text-muted-foreground">
                    {STAGE_META[stage].label}
                  </span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                    <span
                      className={cn("block h-full rounded-full", STAGE_META[stage].bar)}
                      style={{ width: `${open.length ? (count / open.length) * 100 : 0}%` }}
                    />
                  </span>
                  <span className="tabular w-6 text-right font-medium">{count}</span>
                </li>
              );
            })}
          </ul>
        </DataCard>
      </div>
    </div>
  );
}

// --- Leads ---------------------------------------------------------------------------

export function LeadsTab({ profile, onAddLead }: { profile: AgentProfile; onAddLead: () => void }) {
  const { setLeadStage } = useSalesAgentMutations();
  const [stage, setStage] = useState<LeadStage | "all" | "open">("open");
  const [search, setSearch] = useState("");
  const counts = useMemo(() => {
    const map: Record<string, number> = { all: profile.leads.length, open: 0 };
    for (const l of profile.leads) {
      map[l.stage] = (map[l.stage] ?? 0) + 1;
      if (OPEN_STAGES.includes(l.stage)) map["open"] = (map["open"] ?? 0) + 1;
    }
    return map;
  }, [profile.leads]);
  const term = search.trim().toLowerCase();
  const items = profile.leads.filter(
    (l) =>
      (stage === "all" || (stage === "open" ? OPEN_STAGES.includes(l.stage) : l.stage === stage)) &&
      (!term || `${l.name} ${l.company ?? ""} ${l.email} ${l.phone}`.toLowerCase().includes(term)),
  );
  const { rows, pagination } = usePaged(items, `${stage}|${term}`);
  const filters: { id: LeadStage | "all" | "open"; label: string }[] = [
    { id: "open", label: "Open" },
    { id: "all", label: "All" },
    ...LEAD_STAGES.map((s) => ({ id: s, label: STAGE_META[s].label })),
  ];

  async function move(leadId: string, name: string, next: LeadStage) {
    try {
      await setLeadStage(profile.agent.id, leadId, next);
      toast.success(`${name} moved to ${STAGE_META[next].label}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't update the lead.");
    }
  }

  return (
    <DataCard
      title="Leads"
      description="Enquiries this agent is working, and the ones that became customers"
      padded={false}
      actions={
        profile.agent.status !== "inactive" ? (
          <Button size="sm" onClick={onAddLead}>
            <Plus className="size-4" />
            Add lead
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-3 border-b border-border px-5 py-3 lg:flex-row lg:items-center lg:justify-between">
        <div role="radiogroup" aria-label="Lead stage" className="flex flex-wrap gap-1.5">
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              role="radio"
              aria-checked={stage === f.id}
              onClick={() => setStage(f.id)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                stage === f.id
                  ? "border-primary/40 bg-primary-soft text-foreground"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {f.label} <span className="tabular text-muted-foreground">{counts[f.id] ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="relative lg:w-60">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search leads…"
            aria-label="Search leads"
            className="h-9 bg-surface pl-9"
          />
        </div>
      </div>
      {items.length === 0 ? (
        <EmptyState
          icon={<UserPlus className="size-5" />}
          title="No leads here"
          description="Try another stage or search."
        />
      ) : (
        <>
          <TableShell
            minWidth={880}
            head={
              <>
                <Th>Lead</Th>
                <Th>Course interest</Th>
                <Th right>Value</Th>
                <Th>Source</Th>
                <Th>Stage</Th>
                <Th>Created</Th>
              </>
            }
          >
            {rows.map((l) => (
              <tr key={l.id} className="border-b border-border/70 last:border-0">
                <td className={td}>
                  <div className="max-w-[220px]">
                    {l.studentId ? (
                      <Link
                        to="/admin/students/$id"
                        params={{ id: l.studentId }}
                        className="block truncate font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
                      >
                        {l.name}
                      </Link>
                    ) : (
                      <p className="truncate font-medium">{l.name}</p>
                    )}
                    <p className="truncate text-xs text-muted-foreground">
                      {l.company ?? (l.phone || l.email)}
                    </p>
                  </div>
                </td>
                <td className={cn(td, "max-w-[200px] truncate text-muted-foreground")}>
                  {l.courseTitle ?? "Not decided"}
                </td>
                <td className={cn(td, "tabular whitespace-nowrap text-right font-medium")}>
                  {l.value ? formatCurrency(l.value, { compact: true }) : "—"}
                </td>
                <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>{l.source}</td>
                <td className={td}>
                  {l.stage === "converted" ? (
                    <StageBadge stage="converted" />
                  ) : (
                    <Select
                      value={l.stage}
                      onValueChange={(v) => void move(l.id, l.name, v as LeadStage)}
                    >
                      <SelectTrigger
                        className="h-8 w-[130px] text-xs"
                        aria-label={`Stage for ${l.name}`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {LEAD_STAGES.filter((s) => s !== "converted").map((s) => (
                          <SelectItem key={s} value={s}>
                            {STAGE_META[s].label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </td>
                <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>
                  {formatDay(l.createdAt)}
                </td>
              </tr>
            ))}
          </TableShell>
          {pagination}
        </>
      )}
    </DataCard>
  );
}

// --- Customers -----------------------------------------------------------------------

export function CustomersTab({ profile }: { profile: AgentProfile }) {
  const { rows, pagination } = usePaged(profile.customers, "customers");
  return (
    <DataCard
      title="Customers"
      description={`${profile.customers.length} learners this agent signed up and looks after`}
      padded={false}
    >
      {profile.customers.length === 0 ? (
        <EmptyState
          icon={<Users className="size-5" />}
          title="No customers yet"
          description="Won leads become customers once they enrol."
        />
      ) : (
        <>
          <TableShell
            minWidth={640}
            head={
              <>
                <Th>Customer</Th>
                <Th>Joined</Th>
                <Th right>Orders</Th>
                <Th right>Revenue</Th>
                <Th>Status</Th>
              </>
            }
          >
            {rows.map((c) => (
              <tr key={c.id} className="border-b border-border/70 last:border-0">
                <td className={td}>
                  <div className="max-w-[240px]">
                    <Link
                      to="/admin/students/$id"
                      params={{ id: c.id }}
                      className="block truncate font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
                    >
                      {c.name}
                    </Link>
                    <p className="truncate text-xs text-muted-foreground">{c.email}</p>
                  </div>
                </td>
                <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>
                  {formatDay(c.joinedAt)}
                </td>
                <td className={cn(td, "tabular text-right")}>{c.orders}</td>
                <td className={cn(td, "tabular text-right font-medium")}>
                  {formatCurrency(c.revenue)}
                </td>
                <td className={td}>
                  <StatusBadge status={c.status} />
                </td>
              </tr>
            ))}
          </TableShell>
          {pagination}
        </>
      )}
    </DataCard>
  );
}

// --- Orders --------------------------------------------------------------------------

export function OrdersTab({ profile }: { profile: AgentProfile }) {
  const { rows, pagination } = usePaged(profile.orders, "orders");
  return (
    <DataCard
      title="Orders"
      description="Every order placed for this agent's customers"
      padded={false}
    >
      {profile.orders.length === 0 ? (
        <EmptyState icon={<ShoppingBag className="size-5" />} title="No orders yet" />
      ) : (
        <>
          <TableShell
            minWidth={760}
            head={
              <>
                <Th>Order</Th>
                <Th>Customer</Th>
                <Th>Course</Th>
                <Th right>Amount</Th>
                <Th>Status</Th>
              </>
            }
          >
            {rows.map((o) => (
              <tr key={o.id} className="border-b border-border/70 last:border-0">
                <td className={td}>
                  <Link
                    to="/admin/orders/$id"
                    params={{ id: o.id }}
                    className="whitespace-nowrap font-mono text-xs font-semibold outline-none hover:text-primary hover:underline focus-visible:underline"
                  >
                    {o.id}
                  </Link>
                  <p className="whitespace-nowrap text-xs text-muted-foreground">
                    {formatDay(o.createdAt)}
                  </p>
                </td>
                <td className={cn(td, "max-w-[180px] truncate")}>{o.studentName}</td>
                <td className={cn(td, "max-w-[220px] truncate text-muted-foreground")}>
                  {o.courseTitle}
                </td>
                <td className={cn(td, "tabular whitespace-nowrap text-right font-medium")}>
                  {formatCurrency(o.amount)}
                </td>
                <td className={td}>
                  <StatusBadge status={o.status} />
                </td>
              </tr>
            ))}
          </TableShell>
          {pagination}
        </>
      )}
    </DataCard>
  );
}

// --- Sales ---------------------------------------------------------------------------

export function SalesTab({ profile }: { profile: AgentProfile }) {
  const months = [...profile.months].reverse();
  const total = profile.months.reduce((s, m) => s + m.revenue, 0);
  const hit = profile.months.filter((m) => m.target && m.revenue >= m.target).length;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MiniStat
          label="Revenue · 12 months"
          value={formatCurrency(total, { compact: true })}
          icon={<CircleDollarSign className="size-4" />}
        />
        <MiniStat
          label="Sales · 12 months"
          value={formatNumber(profile.months.reduce((s, m) => s + m.sales, 0))}
          icon={<BadgeCheck className="size-4" />}
        />
        <MiniStat
          label="Months on target"
          value={`${hit} of 12`}
          icon={<Target className="size-4" />}
        />
        <MiniStat
          label="Average sale"
          value={formatCurrency(
            profile.lifetime.sales ? profile.lifetime.revenue / profile.lifetime.sales : 0,
            { compact: true },
          )}
          icon={<Briefcase className="size-4" />}
        />
      </div>
      <DataCard title="Monthly sales vs target" description="Most recent first" padded={false}>
        <TableShell
          minWidth={640}
          head={
            <>
              <Th>Month</Th>
              <Th right>Sales</Th>
              <Th right>Revenue</Th>
              <Th right>Target</Th>
              <Th>Attainment</Th>
            </>
          }
        >
          {months.map((m) => (
            <tr key={m.month} className="border-b border-border/70 last:border-0">
              <td className={cn(td, "font-medium")}>{m.label}</td>
              <td className={cn(td, "tabular text-right")}>{formatNumber(m.sales)}</td>
              <td className={cn(td, "tabular text-right font-medium")}>
                {formatCurrency(m.revenue, { compact: true })}
              </td>
              <td className={cn(td, "tabular text-right text-muted-foreground")}>
                {m.target ? formatCurrency(m.target, { compact: true }) : "—"}
              </td>
              <td className={cn(td, "w-48")}>
                {m.target ? (
                  <AttainmentBar
                    value={(m.revenue / m.target) * 100}
                    label={`${m.label} attainment`}
                  />
                ) : (
                  <span className="text-xs text-muted-foreground">Not employed</span>
                )}
              </td>
            </tr>
          ))}
        </TableShell>
      </DataCard>
    </div>
  );
}

// --- Commission ----------------------------------------------------------------------

export function CommissionTab({ profile }: { profile: AgentProfile }) {
  const [status, setStatus] = useState("all");
  const s = profile.commissionSummary;
  const items = profile.commissions.filter((c) => status === "all" || c.status === status);
  const { rows, pagination } = usePaged(items, status);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MiniStat
          label="Lifetime earned"
          value={formatCurrency(s.earned, { compact: true })}
          icon={<CircleDollarSign className="size-4" />}
        />
        <MiniStat
          label="Pending (validation)"
          value={formatCurrency(s.onHold, { compact: true })}
          icon={<Clock className="size-4" />}
        />
        <MiniStat
          label="Available in wallet"
          value={formatCurrency(s.payable, { compact: true })}
          icon={<Wallet className="size-4" />}
        />
        <MiniStat
          label="Paid out"
          value={formatCurrency(s.paid, { compact: true })}
          icon={<Send className="size-4" />}
        />
      </div>
      <DataCard
        title="Commission"
        description={`${profile.agent.commissionRate}% on each paid sale (rate at the time of sale) · credited to the agent's wallet after validation`}
        padded={false}
        actions={
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="h-8 w-[150px] text-xs" aria-label="Commission status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="pending">On hold</SelectItem>
              <SelectItem value="approved">In next payroll</SelectItem>
              <SelectItem value="paid">Paid</SelectItem>
              <SelectItem value="reversed">Reversed</SelectItem>
            </SelectContent>
          </Select>
        }
      >
        {items.length === 0 ? (
          <EmptyState
            icon={<Handshake className="size-5" />}
            title="No commission here"
            description="Commission is earned when a customer's order is paid."
          />
        ) : (
          <>
            <TableShell
              minWidth={860}
              head={
                <>
                  <Th>Order</Th>
                  <Th>Customer</Th>
                  <Th right>Order amount</Th>
                  <Th right>Rate</Th>
                  <Th right>Commission</Th>
                  <Th>Status</Th>
                  <Th>Payroll</Th>
                </>
              }
            >
              {rows.map((c) => (
                <tr key={c.orderId} className="border-b border-border/70 last:border-0">
                  <td className={td}>
                    <Link
                      to="/admin/orders/$id"
                      params={{ id: c.orderId }}
                      className="whitespace-nowrap font-mono text-xs font-semibold outline-none hover:text-primary hover:underline focus-visible:underline"
                    >
                      {c.orderId}
                    </Link>
                    <p className="whitespace-nowrap text-xs text-muted-foreground">
                      {formatDay(c.earnedAt)}
                    </p>
                  </td>
                  <td className={td}>
                    <p className="max-w-[180px] truncate">{c.customerName}</p>
                    <p className="max-w-[180px] truncate text-xs text-muted-foreground">
                      {c.courseTitle}
                    </p>
                  </td>
                  <td
                    className={cn(td, "tabular whitespace-nowrap text-right text-muted-foreground")}
                  >
                    {formatCurrency(c.orderAmount)}
                  </td>
                  <td className={cn(td, "tabular text-right text-muted-foreground")}>{c.rate}%</td>
                  <td
                    className={cn(
                      td,
                      "tabular whitespace-nowrap text-right font-semibold",
                      c.status === "reversed" && "text-muted-foreground line-through",
                    )}
                  >
                    {formatCurrency(c.amount)}
                  </td>
                  <td className={td}>
                    <ToneBadge
                      {...(c.status === "approved"
                        ? { tone: "info" as const, label: "In next payroll" }
                        : COMMISSION_STATUS[c.status]!)}
                    />
                  </td>
                  <td className={cn(td, "whitespace-nowrap text-muted-foreground")}>
                    {c.status === "reversed" ? "—" : formatDay(c.payrollAt)}
                  </td>
                </tr>
              ))}
            </TableShell>
            {pagination}
          </>
        )}
      </DataCard>
    </div>
  );
}

// --- Performance ---------------------------------------------------------------------

export function PerformanceTab({ profile }: { profile: AgentProfile }) {
  const { quarter, lifetime } = profile;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MiniStat
          label="Target attainment · 90 days"
          value={formatPct(quarter.attainment)}
          icon={<Target className="size-4" />}
        />
        <MiniStat
          label="Lead → customer · 90 days"
          value={formatPct(quarter.conversion)}
          icon={<UserPlus className="size-4" />}
        />
        <MiniStat
          label="Revenue · all time"
          value={formatCurrency(lifetime.revenue, { compact: true })}
          icon={<CircleDollarSign className="size-4" />}
        />
        <MiniStat
          label="Team rank · 90 days"
          value={profile.rank ? `#${profile.rank}` : "—"}
          icon={<BadgeCheck className="size-4" />}
        />
      </div>
      <DataCard title="Revenue vs target" description="Last 12 months">
        <TargetChart data={profile.months} />
      </DataCard>
      <DataCard title="Top courses sold" padded={false}>
        {profile.topCourses.length === 0 ? (
          <EmptyState title="No sales yet" />
        ) : (
          <ul className="divide-y divide-border">
            {profile.topCourses.map((c) => (
              <li key={c.title} className="flex items-center gap-4 px-5 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{c.title}</span>
                  <span className="text-xs text-muted-foreground">
                    {c.sales} {c.sales === 1 ? "sale" : "sales"}
                  </span>
                </span>
                <span className="tabular text-sm font-semibold">
                  {formatCurrency(c.revenue, { compact: true })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DataCard>
    </div>
  );
}

// --- Activity ------------------------------------------------------------------------

const ACTIVITY_ICONS: Record<AgentActivityItem["kind"], { icon: ReactNode; tone: string }> = {
  account: { icon: <UserPlus className="size-4" />, tone: "bg-primary-soft text-primary" },
  lead: { icon: <Users className="size-4" />, tone: "bg-info-soft text-info" },
  call: { icon: <Phone className="size-4" />, tone: "bg-muted text-muted-foreground" },
  meeting: {
    icon: <CalendarClock className="size-4" />,
    tone: "bg-warning-soft text-warning-foreground",
  },
  sale: { icon: <BadgeCheck className="size-4" />, tone: "bg-success-soft text-success" },
  admin: {
    icon: <ShieldAlert className="size-4" />,
    tone: "bg-warning-soft text-warning-foreground",
  },
};

export function ActivityTab({ profile }: { profile: AgentProfile }) {
  return (
    <DataCard title="Activity" description="Most recent first">
      {profile.activity.length === 0 ? (
        <EmptyState title="No activity yet" />
      ) : (
        <ol>
          {profile.activity.map((item, index) => {
            const { icon, tone } = ACTIVITY_ICONS[item.kind];
            return (
              <li key={item.id} className="relative flex gap-3 pb-5 last:pb-0">
                {index < profile.activity.length - 1 ? (
                  <span
                    className="absolute bottom-0 left-4 top-9 w-px bg-border"
                    aria-hidden="true"
                  />
                ) : null}
                <span
                  className={cn(
                    "relative z-10 grid size-8 shrink-0 place-items-center rounded-full",
                    tone,
                  )}
                >
                  {icon}
                </span>
                <div className="min-w-0 pt-1">
                  <p className="text-sm text-foreground">{item.text}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDay(item.at)} · {formatRelative(item.at)} · {item.actor}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </DataCard>
  );
}
