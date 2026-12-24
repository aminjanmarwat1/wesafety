import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  Award,
  BookOpen,
  CalendarDays,
  Coins,
  Link2,
  MousePointerClick,
  Percent,
  Receipt,
  ShoppingCart,
  TrendingUp,
  UserCheck,
  UserPlus,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import type { AffiliatePerformance } from "@/api/affiliates";
import { changeOf, rangeLabel, useMyPerformance } from "@/hooks/useAffiliates";
import { formatCurrency, formatNumber, formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AffiliateRange } from "@/lib/affiliatePortal";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { ChartCard, MetricTrendChart } from "../dashboard/AffiliateCharts";
import { AffiliateRangeFilter } from "../dashboard/AffiliateRangeFilter";
import { PERFORMANCE_PRESETS, comparisonHint } from "../dashboard/affiliateMeta";

const th =
  "whitespace-nowrap px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground";
const thNum = cn(th, "text-right");
const td = "px-4 py-3 align-middle";
const tdNum = cn(td, "tabular text-right");

/** Series in the charts' point shape; "leads" carries sign-ups for the sign-up trend. */
function chartPoints(d: AffiliatePerformance | undefined) {
  return (d?.series ?? []).map((p) => ({
    label: p.label,
    clicks: p.clicks,
    leads: p.signups,
    conversions: p.conversions,
    revenue: p.revenue,
    commission: p.commission ?? 0,
  }));
}

function Share({ value, max }: { value: number; max: number }) {
  return (
    <div className="mt-1 h-1 w-full rounded-full bg-muted" aria-hidden="true">
      <div
        className="h-full rounded-full bg-primary/70"
        style={{ width: `${max ? Math.max(2, (value / max) * 100) : 0}%` }}
      />
    </div>
  );
}

function SummaryRow({
  icon,
  label,
  value,
  hint,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="flex items-center gap-3 py-3">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-muted-foreground">{label}</p>
        {hint ? <p className="truncate text-[11px] text-muted-foreground/80">{hint}</p> : null}
      </div>
      <p className="tabular text-right text-sm font-semibold">{value}</p>
    </div>
  );
}

function SummaryCard({ d, label }: { d: AffiliatePerformance; label: string }) {
  const t = d.totals;
  const best = d.series.reduce<AffiliatePerformance["series"][number] | null>(
    (top, p) => (p.revenue > (top?.revenue ?? 0) ? p : top),
    null,
  );
  const bestCourse = d.courses.find((c) => c.revenue > 0);
  const bestLink = d.links.find((l) => l.stats.revenue > 0);
  const periodWord =
    d.range.granularity === "month"
      ? "Best month"
      : d.range.granularity === "week"
        ? "Best week"
        : "Best day";
  return (
    <section
      aria-labelledby="summary-title"
      className="flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-card"
    >
      <div className="border-b border-border bg-primary-soft/60 px-5 py-4 text-foreground">
        <h2 id="summary-title" className="text-sm font-semibold">
          Performance summary
        </h2>
        <p className="text-xs opacity-90">{label}</p>
        <div className="mt-4 grid grid-cols-2 gap-4">
          <div>
            <p className="text-[11px] uppercase tracking-wider opacity-80">
              Total revenue generated
            </p>
            <p className="tabular mt-0.5 text-xl font-semibold">
              {formatCurrency(t.revenue, { compact: true })}
            </p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wider opacity-80">Commission earned</p>
            <p className="tabular mt-0.5 text-xl font-semibold">
              {formatCurrency(d.commission.earned, { compact: true })}
            </p>
          </div>
        </div>
      </div>
      <div className="flex-1 divide-y divide-border px-5">
        <SummaryRow
          icon={<Receipt className="size-4" />}
          label="Average order value"
          value={formatCurrency(t.paidOrders ? t.revenue / t.paidOrders : 0)}
          hint="Revenue per paid order"
        />
        <SummaryRow
          icon={<ShoppingCart className="size-4" />}
          label="Orders"
          value={formatNumber(t.orders)}
          hint={`${formatNumber(t.paidOrders)} paid · cancelled orders don't count`}
        />
        <SummaryRow
          icon={<Percent className="size-4" />}
          label="Conversion rate"
          value={`${t.conversionRate.toFixed(1)}%`}
          hint="Registered learners who went on to pay"
        />
        <SummaryRow
          icon={<Coins className="size-4" />}
          label="Commission"
          value={formatCurrency(d.commission.earned)}
          hint={`Pending ${formatCurrency(d.commission.pending)} · available ${formatCurrency(d.commission.available)} · paid ${formatCurrency(d.commission.paid)} · reversed ${formatCurrency(d.commission.reversed)}`}
        />
      </div>
      <div className="space-y-2 border-t border-border bg-surface/50 px-5 py-4 text-xs">
        <p className="flex items-center gap-2">
          <Award className="size-3.5 shrink-0 text-warning-foreground" />
          <span className="text-muted-foreground">Top course:</span>
          <span className="truncate font-medium">{bestCourse?.title ?? "—"}</span>
        </p>
        <p className="flex items-center gap-2">
          <Link2 className="size-3.5 shrink-0 text-primary" />
          <span className="text-muted-foreground">Top link:</span>
          <span className="truncate font-medium">{bestLink?.name ?? "—"}</span>
        </p>
        <p className="flex items-center gap-2">
          <CalendarDays className="size-3.5 shrink-0 text-success" />
          <span className="text-muted-foreground">{periodWord}:</span>
          <span className="truncate font-medium">
            {best && best.revenue ? `${best.label} · ${formatCurrency(best.revenue)}` : "—"}
          </span>
        </p>
      </div>
    </section>
  );
}

/** The affiliate's own performance — aggregated on the server from clicks, referrals and orders. */
export function PerformancePage({
  range,
  onRangeChange,
}: {
  range: AffiliateRange;
  onRangeChange: (range: AffiliateRange) => void;
}) {
  const q = useMyPerformance(range);
  const d = q.data;
  const t = d?.totals;
  const p = d?.previous;
  const hint = comparisonHint(range.preset);
  const label = rangeLabel(range);
  const points = chartPoints(d);
  const per =
    d?.range.granularity === "month"
      ? "per month"
      : d?.range.granularity === "week"
        ? "per week"
        : "per day";
  const change = (a: number | undefined, b: number | undefined) =>
    range.preset === "today" || !t ? undefined : (changeOf(a ?? 0, b ?? 0) ?? undefined);
  const changeText = (a: number | undefined, b: number | undefined) => {
    const c = change(a, b);
    return c === undefined ? hint : `${formatPercent(c)} ${hint}`;
  };

  const trends = [
    {
      metric: "leads" as const,
      title: "Sign-up Trend",
      description: "Learners who signed up through your links",
      color: "var(--color-chart-5)",
      value: t?.signups,
      prev: p?.signups,
    },
    {
      metric: "conversions" as const,
      title: "Conversion Trend",
      description: "Referrals who paid for a course",
      color: "var(--color-chart-3)",
      value: t?.conversions,
      prev: p?.conversions,
    },
    {
      metric: "revenue" as const,
      title: "Revenue Trend",
      description: "Course sales made through your links",
      color: "var(--color-chart-2)",
      value: t?.revenue,
      prev: p?.revenue,
      currency: true,
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Performance"
        description="Analyze your affiliate marketing performance."
        actions={
          <AffiliateRangeFilter
            value={range}
            onChange={onRangeChange}
            presets={PERFORMANCE_PRESETS}
          />
        }
      />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load your performance"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <div className="space-y-5" aria-busy={q.fetching}>
          <section
            aria-label="Performance totals"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6"
          >
            <AdminKpiCard
              label="Clicks"
              value={formatNumber(t?.clicks ?? 0)}
              change={change(t?.clicks, p?.clicks)}
              hint={hint}
              icon={<MousePointerClick className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Leads"
              value={formatNumber(t?.leads ?? 0)}
              change={change(t?.leads, p?.leads)}
              hint={hint}
              icon={<UserPlus className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Registrations"
              value={formatNumber(t?.signups ?? 0)}
              change={change(t?.signups, p?.signups)}
              hint={hint}
              icon={<UserCheck className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Conversions"
              value={formatNumber(t?.conversions ?? 0)}
              change={change(t?.conversions, p?.conversions)}
              hint={`${(t?.conversionRate ?? 0).toFixed(1)}% of registrations`}
              icon={<Percent className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Revenue"
              value={formatCurrency(t?.revenue ?? 0)}
              change={change(t?.revenue, p?.revenue)}
              hint={hint}
              icon={<TrendingUp className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="Commission"
              value={formatCurrency(d?.commission.earned ?? 0)}
              change={change(t?.commission.earned, p?.commission.earned)}
              hint={`${formatCurrency(d?.commission.pending ?? 0)} pending · ${formatCurrency(d?.commission.available ?? 0)} available`}
              icon={<Coins className="size-4" />}
              loading={q.loading}
              error={q.error}
            />
          </section>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            <div className="xl:col-span-2">
              <ChartCard
                title="Clicks Trend"
                description={`Visits to your links ${per} · ${changeText(t?.clicks, p?.clicks)}`}
                total={formatNumber(t?.clicks ?? 0)}
                loading={q.loading}
              >
                <MetricTrendChart
                  data={points}
                  metric="clicks"
                  label="Clicks"
                  color="var(--color-chart-1)"
                  height={240}
                />
              </ChartCard>
            </div>
            {q.loading || !d ? (
              <Skeleton className="h-[380px] rounded-xl" />
            ) : (
              <SummaryCard d={d} label={label} />
            )}
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {trends.map((tr) => (
              <ChartCard
                key={tr.title}
                title={tr.title}
                description={`${tr.description} · ${changeText(tr.value, tr.prev)}`}
                total={tr.currency ? formatCurrency(tr.value ?? 0) : formatNumber(tr.value ?? 0)}
                loading={q.loading}
              >
                <MetricTrendChart
                  data={points}
                  metric={tr.metric}
                  label={tr.title.replace(" Trend", "")}
                  color={tr.color}
                  currency={tr.currency ?? false}
                />
              </ChartCard>
            ))}
            <ChartCard
              title="Commission Trend"
              description={`Commission earned on paid orders · ${changeText(t?.commission.earned, p?.commission.earned)}`}
              total={formatCurrency(d?.commission.earned ?? 0)}
              loading={q.loading}
            >
              <MetricTrendChart
                data={points}
                metric="commission"
                label="Commission"
                color="var(--color-chart-4)"
                currency
              />
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 gap-5 2xl:grid-cols-2">
            <section
              aria-labelledby="top-courses-title"
              className="rounded-xl border border-border bg-card shadow-card"
            >
              <div className="flex items-center gap-2 border-b border-border px-5 py-4">
                <BookOpen className="size-4 text-primary" />
                <div>
                  <h2 id="top-courses-title" className="text-sm font-semibold">
                    Top courses
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Courses your referrals bought, by revenue
                  </p>
                </div>
              </div>
              {q.loading || !d ? (
                <div className="space-y-3 p-5">
                  {Array.from({ length: 5 }, (_, i) => (
                    <Skeleton key={i} className="h-9" />
                  ))}
                </div>
              ) : d.courses.length === 0 ? (
                <div className="py-8">
                  <EmptyState
                    title="No course orders"
                    description="None of your referrals ordered a course in this period."
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-sm">
                    <thead className="bg-surface/60">
                      <tr>
                        <th className={th}>Course</th>
                        <th className={thNum}>Orders</th>
                        <th className={thNum}>Paid</th>
                        <th className={thNum}>Revenue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {d.courses.map((c) => (
                        <tr key={c.courseId} className="transition-colors hover:bg-surface/50">
                          <td className={cn(td, "max-w-[260px]")}>
                            <span className="line-clamp-2 font-medium">{c.title}</span>
                            <Share value={c.revenue} max={d.courses[0]!.revenue} />
                          </td>
                          <td className={tdNum}>{formatNumber(c.orders)}</td>
                          <td className={tdNum}>{formatNumber(c.paidOrders)}</td>
                          <td className={tdNum}>{formatCurrency(c.revenue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section
              aria-labelledby="top-links-title"
              className="rounded-xl border border-border bg-card shadow-card"
            >
              <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
                <div className="flex items-center gap-2">
                  <Link2 className="size-4 text-primary" />
                  <div>
                    <h2 id="top-links-title" className="text-sm font-semibold">
                      Top referral links
                    </h2>
                    <p className="text-xs text-muted-foreground">Your links ranked by revenue</p>
                  </div>
                </div>
                <Link
                  to="/affiliate/referral-links"
                  className="shrink-0 rounded-sm text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Manage links
                </Link>
              </div>
              {q.loading || !d ? (
                <div className="space-y-3 p-5">
                  {Array.from({ length: 5 }, (_, i) => (
                    <Skeleton key={i} className="h-9" />
                  ))}
                </div>
              ) : d.links.filter((l) => l.stats.clicks || l.stats.referrals || l.stats.revenue)
                  .length === 0 ? (
                <div className="py-8">
                  <EmptyState
                    title="No link activity"
                    description="None of your links had clicks in this period."
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-sm">
                    <thead className="bg-surface/60">
                      <tr>
                        <th className={th}>Link</th>
                        <th className={thNum}>Clicks</th>
                        <th className={thNum}>Sign-ups</th>
                        <th className={thNum}>Conversions</th>
                        <th className={thNum}>Revenue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {d.links
                        .filter((l) => l.stats.clicks || l.stats.referrals || l.stats.revenue)
                        .map((l, _i, list) => (
                          <tr key={l.id} className="transition-colors hover:bg-surface/50">
                            <td className={cn(td, "max-w-[240px]")}>
                              <Link
                                to="/affiliate/referral-links"
                                search={{ link: l.code }}
                                className="rounded-sm font-medium outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                {l.name}
                              </Link>
                              <span className="block truncate font-mono text-[11px] text-muted-foreground">
                                {l.code}
                              </span>
                              <Share value={l.stats.revenue} max={list[0]!.stats.revenue} />
                            </td>
                            <td className={tdNum}>{formatNumber(l.stats.clicks)}</td>
                            <td className={tdNum}>{formatNumber(l.stats.referrals)}</td>
                            <td className={tdNum}>{formatNumber(l.stats.conversions)}</td>
                            <td className={tdNum}>{formatCurrency(l.stats.revenue)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </PageContainer>
  );
}
