import { useState, type ReactNode } from "react";
import {
  CalendarCheck,
  ChevronRight,
  Clock,
  Coins,
  Percent,
  ShoppingCart,
  Target,
  TrendingUp,
  UserPlus,
  UserRoundPlus,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useCan } from "@/hooks/useCan";
import { useSalesDashboard, useSalesMutations } from "@/hooks/useSalesAgentPortal";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { FollowUp, SalesRange } from "@/api/sales";
import { useSalesTerms } from "../useSalesPreferences";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { ChartCard, Legend } from "../../affiliate/dashboard/AffiliateCharts";
import { TableCard } from "../../affiliate/dashboard/AffiliateTables";
import { AffiliateRangeFilter } from "../../affiliate/dashboard/AffiliateRangeFilter";
import { comparisonHint } from "../../affiliate/dashboard/affiliateMeta";
import { QuickActionDrawer, type QuickAction } from "./QuickActionDrawer";
import {
  FollowUpList,
  LeadFunnel,
  RecentLeadsTable,
  RecentSalesTable,
  SalesPerformanceChart,
  TargetCard,
} from "./SalesWidgets";

function Panel({
  id,
  title,
  description,
  action,
  children,
}: {
  id: string;
  title: string;
  description: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-6"
    >
      <div className="mb-5 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={id} className="text-[15px] font-semibold">
            {title}
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
        </div>
        {action}
      </div>
      <div className="flex-1">{children}</div>
    </section>
  );
}

/** `permission`: what the action's API route requires (Stage 1.3.4) — hidden without it. */
const ACTIONS: {
  key: QuickAction;
  label: string;
  hint: string;
  icon: typeof UserPlus;
  permission: string;
}[] = [
  {
    key: "lead",
    label: "Add Lead",
    hint: "Someone interested in a course",
    icon: UserPlus,
    permission: "leads.create",
  },
  {
    key: "customer",
    label: "Add Customer",
    hint: "Already enrolled with you",
    icon: UserRoundPlus,
    permission: "customers.create",
  },
  {
    key: "order",
    label: "Create Order",
    hint: "Record a course sale",
    icon: ShoppingCart,
    permission: "orders.create",
  },
  {
    key: "followup",
    label: "Record Follow-up",
    hint: "Book the next call",
    icon: CalendarCheck,
    permission: "leads.edit",
  },
];

export function SalesDashboardPage({
  range,
  onRangeChange,
}: {
  range: SalesRange;
  onRangeChange: (range: SalesRange) => void;
}) {
  const q = useSalesDashboard(range);
  const { pendingDays: PENDING_DAYS } = useSalesTerms();
  const d = q.data;
  const k = d?.kpis;
  const { completeFollowUp } = useSalesMutations();
  const [action, setAction] = useState<QuickAction | null>(null);
  const can = useCan();
  const quickActions = ACTIONS.filter((a) => can(a.permission));
  const [busyId, setBusyId] = useState<string | null>(null);
  const hint = comparisonHint(range.preset);

  async function markDone(f: FollowUp) {
    setBusyId(f.id);
    try {
      await completeFollowUp(f.id);
      toast.success("Follow-up done.", { description: `${f.customer} · ${f.course}` });
    } catch {
      toast.error("Couldn't update the follow-up. Try again.");
    } finally {
      setBusyId(null);
    }
  }

  const due = d?.followUps.filter((f) => f.status === "due").length ?? 0;
  const overdue = d?.followUps.filter((f) => f.status === "overdue").length ?? 0;

  return (
    <PageContainer>
      <PageHeader
        title="Dashboard"
        description="Track your sales activity, customers and commission performance."
        actions={<AffiliateRangeFilter value={range} onChange={onRangeChange} />}
      />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load your dashboard"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <div className="space-y-6" aria-busy={q.fetching}>
          {d ? (
            <p
              aria-label="Today at a glance"
              className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-primary/10 bg-primary-soft/50 px-4 py-2.5 text-[13px] text-muted-foreground"
            >
              <span className="font-medium text-foreground">Today</span>
              <span>
                <span className="font-semibold text-foreground">{due}</span> follow-up
                {due === 1 ? "" : "s"} due
              </span>
              <span className={cn(overdue && "text-destructive")}>
                <span className="font-semibold">{overdue}</span> overdue
              </span>
              <span>
                <span className="font-semibold text-foreground">{k?.newLeads.value ?? 0}</span> new
                lead{k?.newLeads.value === 1 ? "" : "s"} waiting for a first call
              </span>
            </p>
          ) : null}

          <section
            aria-label="Key metrics"
            className="mb-4 grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 xl:grid-cols-4"
          >
            <AdminKpiCard
              label="Total Leads"
              value={formatNumber(k?.leads.value ?? 0)}
              change={k?.leads.change ?? undefined}
              hint={hint}
              icon={<Users />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="New Leads"
              value={formatNumber(k?.newLeads.value ?? 0)}
              hint="Not contacted yet"
              icon={<UserPlus />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Customers"
              value={formatNumber(k?.customers.value ?? 0)}
              change={k?.customers.change ?? undefined}
              hint={hint}
              icon={<UserRoundPlus />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Sales"
              value={formatCurrency(k?.sales.value ?? 0)}
              change={k?.sales.change ?? undefined}
              hint={hint}
              icon={<TrendingUp />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Conversion Rate"
              value={`${(k?.conversionRate.value ?? 0).toFixed(1)}%`}
              change={k?.conversionRate.change ?? undefined}
              hint={`pts ${hint}`}
              icon={<Percent />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Commission"
              value={formatCurrency(k?.commission.value ?? 0)}
              change={k?.commission.change ?? undefined}
              hint={`${d?.commissionRate ?? 10}% of sales · ${hint}`}
              icon={<Coins />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Pending Commission"
              value={formatCurrency(k?.pendingCommission ?? 0)}
              hint={`${k?.pendingOrders ?? 0} orders in ${PENDING_DAYS}-day approval`}
              icon={<Clock />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Target Achievement"
              value={`${k?.targetAchievement.value ?? 0}%`}
              change={k?.targetAchievement.change ?? undefined}
              hint={`pts ${hint}`}
              icon={<Target />}
              loading={q.loading}
              error={q.error}
            />
          </section>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
            <div className="min-w-0 xl:col-span-2">
              <ChartCard
                title="Sales Performance"
                description={`Revenue, orders and conversions · ${d?.range.label ?? ""}`}
                total={d ? formatCurrency(d.kpis.sales.value) : ""}
                loading={q.loading}
                legend={
                  <Legend
                    items={[
                      { label: "Sales revenue", color: "var(--color-chart-1)" },
                      { label: "Orders", color: "var(--color-chart-4)", line: true },
                      { label: "Conversions", color: "var(--color-chart-3)", line: true },
                    ]}
                  />
                }
              >
                <SalesPerformanceChart data={d?.series ?? []} />
              </ChartCard>
            </div>
            {d ? (
              <TargetCard target={d.target} range={d.range.label} />
            ) : (
              <div className="h-80 rounded-xl border border-border bg-card" aria-busy="true" />
            )}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 xl:grid-cols-3">
            <Panel
              id="funnel-title"
              title="Lead Funnel"
              description={`How your leads progressed · ${d?.range.label ?? ""}`}
            >
              {d ? <LeadFunnel funnel={d.funnel} /> : <div className="h-52" />}
            </Panel>
            <Panel
              id="followups-title"
              title="Today's Follow-ups"
              description={
                d
                  ? `${d.followUps.length} calls planned · ${d.followUps.filter((f) => f.status === "done").length} done`
                  : "Your call list for today"
              }
            >
              {d ? (
                <FollowUpList
                  items={d.followUps}
                  busyId={busyId}
                  onDone={(f) => void markDone(f)}
                />
              ) : (
                <div className="h-52" />
              )}
            </Panel>
            <Panel
              id="actions-title"
              title="Quick Actions"
              description="Log activity without leaving the dashboard."
            >
              <ul className="-mx-2 divide-y divide-border/60">
                {quickActions.map((a) => (
                  <li key={a.key}>
                    <button
                      type="button"
                      onClick={() => setAction(a.key)}
                      className="group flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left outline-none transition-colors duration-150 hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring/30"
                    >
                      <span
                        className={cn(
                          "grid size-8 shrink-0 place-items-center rounded-full [&_svg]:size-4",
                          a.key === "lead"
                            ? "bg-primary text-primary-foreground"
                            : "bg-primary-soft text-primary",
                        )}
                      >
                        <a.icon />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">+ {a.label}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {a.hint}
                        </span>
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-subtle-foreground transition-transform duration-150 group-hover:translate-x-0.5" />
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-4 flex items-center gap-1.5 border-t border-border pt-3 text-xs text-muted-foreground">
                <Wallet className="size-3.5" />
                You earn {d?.commissionRate ?? 10}% on every sale you record.
              </p>
            </Panel>
          </div>

          <TableCard
            id="recent-leads"
            title="Recent Leads"
            description="Your newest leads and what to do next."
          >
            <RecentLeadsTable rows={d?.recentLeads} />
          </TableCard>

          <TableCard
            id="recent-sales"
            title="Recent Sales"
            description={`Latest orders and your commission · pending for ${PENDING_DAYS} days, then credited to your wallet.`}
          >
            <RecentSalesTable rows={d?.recentSales} />
          </TableCard>
        </div>
      )}

      <QuickActionDrawer action={action} onClose={() => setAction(null)} />
    </PageContainer>
  );
}
