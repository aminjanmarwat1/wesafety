import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { BadgeCheck, CircleDollarSign, MousePointerClick, Percent, UserCheck, UserPlus } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { DataCard } from "@/components/common/StatCard";
import { EmptyState } from "@/components/common/states";
import type { AffiliatePerformance, AffiliateTotals } from "@/api/affiliates";
import { formatCurrency, formatNumber } from "@/lib/format";
import { AFFILIATE_STATUS } from "@/lib/referralMeta";
import { AffiliateAvatar, MiniStat, ShareBar, ToneBadge, TrendChip } from "./AffiliateBits";
import { EarningsChart, TrafficChart } from "./AffiliateCharts";
import { change, formatRate } from "./affiliateMeta";

function Kpis({ totals, previous }: { totals: AffiliateTotals; previous: AffiliateTotals | null }) {
  const trend = (current: number, before: number | undefined) =>
    previous ? <TrendChip value={change(current, before ?? 0)} label="No earlier data" /> : null;
  const stats: { label: string; value: string; icon: ReactNode; hint: ReactNode }[] = [
    { label: "Clicks", value: formatNumber(totals.clicks), icon: <MousePointerClick className="size-4" />, hint: trend(totals.clicks, previous?.clicks) },
    { label: "Leads", value: formatNumber(totals.leads), icon: <UserPlus className="size-4" />, hint: trend(totals.leads, previous?.leads) },
    { label: "Sign-ups", value: formatNumber(totals.signups), icon: <UserCheck className="size-4" />, hint: trend(totals.signups, previous?.signups) },
    { label: "Conversions", value: formatNumber(totals.conversions), icon: <BadgeCheck className="size-4" />, hint: trend(totals.conversions, previous?.conversions) },
    {
      label: "Conversion rate",
      value: formatRate(totals.conversionRate),
      icon: <Percent className="size-4" />,
      hint: previous ? <span className="text-xs text-muted-foreground">was {formatRate(previous.conversionRate)}</span> : null,
    },
    { label: "Revenue", value: formatCurrency(totals.revenue, { compact: true }), icon: <CircleDollarSign className="size-4" />, hint: trend(totals.revenue, previous?.revenue) },
  ];
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 2xl:grid-cols-6">
      {stats.map((s) => (
        <MiniStat key={s.label} {...s} />
      ))}
    </div>
  );
}

function Funnel({ totals }: { totals: AffiliateTotals }) {
  const steps = [
    { label: "Clicks", value: totals.clicks },
    { label: "Leads", value: totals.leads },
    { label: "Student sign-ups", value: totals.signups },
    { label: "Paid conversions", value: totals.conversions },
  ];
  const top = Math.max(1, totals.clicks, totals.leads);
  return (
    <ol className="space-y-3">
      {steps.map((step, i) => {
        const prev = steps[i - 1];
        return (
          <li key={step.label}>
            <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
              <span className="text-foreground">{step.label}</span>
              <span className="tabular font-medium">
                {formatNumber(step.value)}
                {prev ? (
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    {prev.value ? formatRate((step.value / prev.value) * 100) : "—"} of {prev.label.toLowerCase()}
                  </span>
                ) : null}
              </span>
            </div>
            <ShareBar value={(step.value / top) * 100} label={`${step.label} funnel share`} />
          </li>
        );
      })}
    </ol>
  );
}

export function PerformanceSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 2xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-[76px] rounded-xl" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Skeleton className="h-80 rounded-xl" />
        <Skeleton className="h-80 rounded-xl" />
      </div>
    </div>
  );
}

/** KPIs, traffic and revenue charts, funnel, top courses and (programme-wide) a leaderboard — from MySQL. */
export function PerformancePanel({ report, periodText, leaderboard = false }: { report: AffiliatePerformance; periodText: string; leaderboard?: boolean }) {
  const { totals, previous, series, courses } = report;
  const nothing = totals.clicks === 0 && totals.conversions === 0 && totals.leads === 0 && totals.orders === 0;
  return (
    <div className="space-y-4">
      <Kpis totals={totals} previous={previous} />
      {nothing ? (
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <EmptyState
            icon={<MousePointerClick className="size-5" />}
            title="No referral activity in this period"
            description="Clicks, leads and sales appear here once referral links are shared."
          />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <DataCard title="Traffic & conversions" description={periodText}>
              <TrafficChart data={series} />
            </DataCard>
            <DataCard title="Attributed revenue" description={`${periodText} · ${formatCurrency(report.commission.earned)} commission earned`}>
              <EarningsChart data={series} />
            </DataCard>
          </div>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <DataCard title="Conversion funnel" description="From link click to paid order">
              <Funnel totals={totals} />
            </DataCard>
            <DataCard title="Top courses" description="By referred revenue" padded={false} className="xl:col-span-2">
              {courses.length === 0 ? (
                <EmptyState title="No sales in this period" />
              ) : (
                <ul className="divide-y divide-border">
                  {courses.map((course) => (
                    <li key={course.courseId} className="flex items-center gap-4 px-5 py-3">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{course.title}</span>
                        <span className="text-xs text-muted-foreground">
                          {formatNumber(course.paidOrders)} paid · {formatNumber(course.orders)} {course.orders === 1 ? "order" : "orders"}
                        </span>
                      </span>
                      <span className="hidden w-40 sm:flex">
                        <ShareBar value={totals.revenue ? (course.revenue / totals.revenue) * 100 : 0} label={`${course.title} share of revenue`} />
                      </span>
                      <span className="tabular w-24 text-right text-sm font-semibold">{formatCurrency(course.revenue, { compact: true })}</span>
                    </li>
                  ))}
                </ul>
              )}
            </DataCard>
          </div>
        </>
      )}

      {leaderboard ? (
        <DataCard title="Leaderboard" description={`Affiliates ranked by revenue · ${periodText.toLowerCase()}`} padded={false}>
          {report.leaderboard.length === 0 ? (
            <EmptyState title="No attributed sales in this period" />
          ) : (
            <div className="relative overflow-x-auto scrollbar-slim">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
                    <th scope="col" className="w-12 px-5 py-3 text-left font-semibold">
                      #
                    </th>
                    <th scope="col" className="px-3 py-3 text-left font-semibold">
                      Affiliate
                    </th>
                    <th scope="col" className="px-3 py-3 text-right font-semibold">
                      Paid orders
                    </th>
                    <th scope="col" className="px-3 py-3 text-right font-semibold">
                      Revenue
                    </th>
                    <th scope="col" className="w-48 px-5 py-3 text-left font-semibold">
                      Share
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {report.leaderboard.map((row, i) => {
                    const share = totals.revenue ? (row.revenue / totals.revenue) * 100 : 0;
                    return (
                      <tr key={row.id} className="border-b border-border/70 last:border-0">
                        <td className="tabular px-5 py-3 font-semibold text-muted-foreground">{i + 1}</td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-3">
                            <AffiliateAvatar id={row.id} name={row.name} size="sm" />
                            <div className="min-w-0 max-w-[220px]">
                              <Link
                                to="/admin/affiliates/$id"
                                params={{ id: row.id }}
                                search={{ tab: "performance" }}
                                className="block truncate font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
                              >
                                {row.name}
                              </Link>
                              {row.status !== "active" ? (
                                <ToneBadge tone={AFFILIATE_STATUS[row.status].tone} label={AFFILIATE_STATUS[row.status].label} />
                              ) : (
                                <p className="font-mono text-[11px] text-muted-foreground">{row.code}</p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="tabular px-3 py-3 text-right font-medium">{formatNumber(row.orders)}</td>
                        <td className="tabular whitespace-nowrap px-3 py-3 text-right font-medium">{formatCurrency(row.revenue, { compact: true })}</td>
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-2">
                            <ShareBar value={share} label={`${row.name} share of revenue`} />
                            <span className="tabular w-10 text-right text-xs text-muted-foreground">{share.toFixed(0)}%</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </DataCard>
      ) : null}
    </div>
  );
}
