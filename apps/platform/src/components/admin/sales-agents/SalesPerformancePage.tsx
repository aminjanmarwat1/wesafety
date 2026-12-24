import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { BadgeCheck, CircleDollarSign, Target, TrendingUp, UserPlus, Wallet } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { DataCard } from "@/components/common/StatCard";
import { EmptyState, ErrorState } from "@/components/common/states";
import { useSalesTeam } from "@/hooks/useAdminSalesAgents";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { AGENT_PERIODS, type AgentPeriod } from "@/api/salesAgents";
import { MiniStat, TrendChip } from "../affiliates/AffiliateBits";
import { change } from "../affiliates/affiliateMeta";
import { AgentAvatar, AgentStatusBadge, AttainmentBar, TargetChart } from "./AgentBits";
import { PERIOD_HINT, STAGE_META, formatPct } from "./agentMeta";

export function SalesPeriodTabs({
  value,
  onChange,
}: {
  value: AgentPeriod;
  onChange: (p: AgentPeriod) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Period"
      className="inline-flex flex-wrap rounded-lg border border-border bg-card p-0.5 shadow-card"
    >
      {AGENT_PERIODS.map((p) => (
        <button
          key={p.id}
          type="button"
          role="radio"
          aria-checked={value === p.id}
          onClick={() => onChange(p.id)}
          className={cn(
            "rounded-md px-3 py-1.5 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
            value === p.id
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}

export function SalesPerformancePage({
  period,
  onPeriodChange,
}: {
  period: AgentPeriod;
  onPeriodChange: (p: AgentPeriod) => void;
}) {
  const report = useSalesTeam(period);
  const data = report.data;
  const trend = (now: number, before: number | undefined): ReactNode =>
    data?.previous ? <TrendChip value={change(now, before ?? 0)} label="No earlier data" /> : null;

  return (
    <PageContainer>
      <PageHeader
        title="Sales performance"
        description="How the sales team is tracking against its targets."
        actions={<SalesPeriodTabs value={period} onChange={onPeriodChange} />}
      />
      {report.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load performance"
            description="Check your connection and try again."
            onRetry={report.refetch}
          />
        </div>
      ) : report.loading || !data ? (
        <div className="space-y-4" aria-busy="true">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 2xl:grid-cols-6">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-[76px] rounded-xl" />
            ))}
          </div>
          <Skeleton className="h-80 rounded-xl" />
        </div>
      ) : data.leaderboard.length === 0 ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <EmptyState
            title="No sales agents yet"
            description="Add sales agents to track team performance."
          />
        </div>
      ) : (
        <div className={cn("space-y-4 transition-opacity", report.refreshing && "opacity-60")}>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 2xl:grid-cols-6">
            <MiniStat
              label="Revenue"
              value={formatCurrency(data.totals.revenue, { compact: true })}
              icon={<CircleDollarSign className="size-4" />}
              hint={trend(data.totals.revenue, data.previous?.revenue)}
            />
            <MiniStat
              label="Team target"
              value={formatCurrency(data.totals.target, { compact: true })}
              icon={<Target className="size-4" />}
              hint={
                <span className="text-xs text-muted-foreground">
                  {formatPct(data.totals.attainment)} reached
                </span>
              }
            />
            <MiniStat
              label="Sales"
              value={formatNumber(data.totals.sales)}
              icon={<BadgeCheck className="size-4" />}
              hint={trend(data.totals.sales, data.previous?.sales)}
            />
            <MiniStat
              label="Average sale"
              value={formatCurrency(data.totals.avgDeal, { compact: true })}
              icon={<TrendingUp className="size-4" />}
            />
            <MiniStat
              label="Leads"
              value={formatNumber(data.totals.leads)}
              icon={<UserPlus className="size-4" />}
              hint={
                <span className="text-xs text-muted-foreground">
                  {formatPct(data.totals.conversion)} became customers
                </span>
              }
            />
            <MiniStat
              label="Commission"
              value={formatCurrency(data.totals.commission, { compact: true })}
              icon={<Wallet className="size-4" />}
              hint={trend(data.totals.commission, data.previous?.commission)}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <DataCard
              title="Team revenue vs target"
              description="Last 12 months"
              className="min-w-0 xl:col-span-2"
            >
              <TargetChart data={data.months} />
            </DataCard>
            <DataCard title="Pipeline" description={`Leads created ${PERIOD_HINT[period]}`}>
              <ul className="space-y-3">
                {data.pipeline.map((p) => {
                  const max = Math.max(1, ...data.pipeline.map((x) => x.count));
                  return (
                    <li key={p.stage}>
                      <div className="mb-1 flex justify-between text-sm">
                        <span>{STAGE_META[p.stage].label}</span>
                        <span className="tabular font-medium">
                          {formatNumber(p.count)}
                          <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                            {formatCurrency(p.value, { compact: true })}
                          </span>
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-muted">
                        <div
                          className={cn("h-full rounded-full", STAGE_META[p.stage].bar)}
                          style={{ width: `${(p.count / max) * 100}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </DataCard>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <DataCard
              title="Leaderboard"
              description={`Ranked by target attainment ${PERIOD_HINT[period]}`}
              padded={false}
              className="min-w-0 xl:col-span-2"
            >
              <div className="relative overflow-x-auto scrollbar-slim">
                <table className="w-full min-w-[720px] text-sm">
                  <thead>
                    <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
                      <th scope="col" className="w-10 px-5 py-3 text-left font-semibold">
                        #
                      </th>
                      <th scope="col" className="px-3 py-3 text-left font-semibold">
                        Agent
                      </th>
                      <th scope="col" className="px-3 py-3 text-right font-semibold">
                        Sales
                      </th>
                      <th scope="col" className="px-3 py-3 text-right font-semibold">
                        Revenue
                      </th>
                      <th scope="col" className="px-3 py-3 text-right font-semibold">
                        Target
                      </th>
                      <th scope="col" className="w-44 px-5 py-3 text-left font-semibold">
                        Attainment
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.leaderboard.map((r, i) => (
                      <tr key={r.id} className="border-b border-border/70 last:border-0">
                        <td className="tabular px-5 py-3 font-semibold text-muted-foreground">
                          {i + 1}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-3">
                            <AgentAvatar id={r.id} name={r.name} size="sm" />
                            <div className="min-w-0">
                              <Link
                                to="/admin/sales-agents/$id"
                                params={{ id: r.id }}
                                search={{ tab: "performance" }}
                                className="block truncate font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
                              >
                                {r.name}
                              </Link>
                              {r.status !== "active" ? (
                                <AgentStatusBadge status={r.status} />
                              ) : (
                                <p className="text-xs text-muted-foreground">{r.region}</p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="tabular px-3 py-3 text-right">{formatNumber(r.sales)}</td>
                        <td className="tabular whitespace-nowrap px-3 py-3 text-right font-medium">
                          {formatCurrency(r.revenue, { compact: true })}
                        </td>
                        <td className="tabular whitespace-nowrap px-3 py-3 text-right text-muted-foreground">
                          {r.target ? formatCurrency(r.target, { compact: true }) : "—"}
                        </td>
                        <td className="w-44 px-5 py-3">
                          {r.target ? (
                            <AttainmentBar value={r.attainment} label={`${r.name} attainment`} />
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </DataCard>
            <DataCard title="Top courses sold" description={PERIOD_HINT[period]} padded={false}>
              {data.topCourses.length === 0 ? (
                <EmptyState title="No sales in this period" />
              ) : (
                <ul className="divide-y divide-border">
                  {data.topCourses.map((c) => (
                    <li key={c.title} className="flex items-center gap-3 px-5 py-3">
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
        </div>
      )}
    </PageContainer>
  );
}
