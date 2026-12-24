import type { ReactNode } from "react";
import {
  Award,
  Coins,
  Megaphone,
  Percent,
  ReceiptText,
  ShoppingBag,
  TrendingUp,
  UserRoundCheck,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useSalesPerformance } from "@/hooks/useSalesAgentPortal";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Kpi, PerformanceRange, SalesPerformance } from "@/api/sales";
import { useSalesTerms } from "../useSalesPreferences";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { ChartCard, Legend } from "../../affiliate/dashboard/AffiliateCharts";
import {
  CustomerConversionChart,
  LeadConversionChart,
  OrdersTrendChart,
  RevenueTrendChart,
} from "./PerformanceCharts";
import { PageViewTabs } from "../PageViewTabs";
import { PerformanceRangeFilter } from "./PerformanceRangeFilter";

const th =
  "whitespace-nowrap px-4 py-3 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground first:pl-5 last:pr-5";
const td = "px-4 py-3 align-middle first:pl-5 last:pr-5";
const num = "tabular whitespace-nowrap text-right";

const HINT: Record<string, string> = {
  today: "vs yesterday",
  "7d": "vs previous 7 days",
  "30d": "vs previous 30 days",
  "90d": "vs previous 3 months",
  year: "no earlier data to compare",
  custom: "vs previous period",
};

function Share({
  value,
  max,
  tone = "primary",
}: {
  value: number;
  max: number;
  tone?: "primary" | "muted";
}) {
  return (
    <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden="true">
      <div
        className={cn("h-full rounded-full", tone === "primary" ? "bg-primary" : "bg-primary/40")}
        style={{ width: `${max ? Math.max(2, (value / max) * 100) : 0}%` }}
      />
    </div>
  );
}

function TableCard({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-xl border border-border bg-card">
      <div className="border-b border-border px-5 py-4">
        <h2 id={id} className="text-sm font-semibold">
          {title}
        </h2>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      {/* "relative" keeps sr-only text inside the scroll box on narrow screens. */}
      <div className="relative overflow-x-auto">{children}</div>
    </section>
  );
}

function CourseTable({ d }: { d: SalesPerformance }) {
  const maxRevenue = Math.max(0, ...d.courses.map((c) => c.revenue));
  const total = d.courses.reduce(
    (a, c) => ({
      leads: a.leads + c.leads,
      customers: a.customers + c.customers,
      orders: a.orders + c.orders,
      revenue: a.revenue + c.revenue,
      commission: a.commission + c.commission,
    }),
    { leads: 0, customers: 0, orders: 0, revenue: 0, commission: 0 },
  );
  return (
    <table className="w-full min-w-[760px] text-sm">
      <thead>
        <tr className="border-b border-border">
          <th className={th}>Course</th>
          <th className={cn(th, "text-right")}>Leads</th>
          <th className={cn(th, "text-right")}>Orders</th>
          <th className={cn(th, "text-right")}>Revenue</th>
          <th className={cn(th, "text-right")}>Conversion Rate</th>
          <th className={cn(th, "text-right")}>Commission</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border/70">
        {d.courses.map((c) => (
          <tr key={c.course} className="transition-colors hover:bg-surface">
            <td className={cn(td, "font-medium")}>{c.course}</td>
            <td className={cn(td, num)}>{formatNumber(c.leads)}</td>
            <td className={cn(td, num)}>{formatNumber(c.orders)}</td>
            <td className={cn(td, num)}>
              <span className="inline-flex items-center justify-end gap-3">
                <Share value={c.revenue} max={maxRevenue} />
                <span className="w-24 font-medium">{formatCurrency(c.revenue)}</span>
              </span>
            </td>
            <td className={cn(td, num)}>{c.leads ? `${c.conversionRate.toFixed(1)}%` : "—"}</td>
            <td className={cn(td, num, "text-success")}>{formatCurrency(c.commission)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t border-border bg-surface/60 font-semibold">
          <td className={td}>All courses</td>
          <td className={cn(td, num)}>{formatNumber(total.leads)}</td>
          <td className={cn(td, num)}>{formatNumber(total.orders)}</td>
          <td className={cn(td, num)}>{formatCurrency(total.revenue)}</td>
          <td className={cn(td, num)}>
            {total.leads ? `${((total.customers / total.leads) * 100).toFixed(1)}%` : "—"}
          </td>
          <td className={cn(td, num, "text-success")}>{formatCurrency(total.commission)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

function SourceTable({ d }: { d: SalesPerformance }) {
  // The named sources first (best first); "Other" always last.
  const rows = [
    ...d.sources.filter((s) => s.source !== "Other"),
    ...d.sources.filter((s) => s.source === "Other"),
  ];
  const maxRate = Math.max(0, ...rows.map((s) => s.conversionRate));
  const total = rows.reduce(
    (a, s) => ({
      leads: a.leads + s.leads,
      conversions: a.conversions + s.conversions,
      revenue: a.revenue + s.revenue,
    }),
    { leads: 0, conversions: 0, revenue: 0 },
  );
  return (
    <table className="w-full min-w-[640px] text-sm">
      <thead>
        <tr className="border-b border-border">
          <th className={th}>Source</th>
          <th className={cn(th, "text-right")}>Leads</th>
          <th className={cn(th, "text-right")}>Conversions</th>
          <th className={cn(th, "text-right")}>Revenue</th>
          <th className={cn(th, "text-right")}>Conversion Rate</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border/70">
        {rows.map((s) => (
          <tr
            key={s.source}
            className={cn(
              "transition-colors hover:bg-surface",
              s.source === "Other" && "text-muted-foreground",
            )}
          >
            <td className={cn(td, "font-medium")}>{s.source}</td>
            <td className={cn(td, num)}>{formatNumber(s.leads)}</td>
            <td className={cn(td, num)}>{formatNumber(s.conversions)}</td>
            <td className={cn(td, num)}>{formatCurrency(s.revenue)}</td>
            <td className={cn(td, num)}>
              <span className="inline-flex items-center justify-end gap-3">
                <Share
                  value={s.conversionRate}
                  max={maxRate}
                  tone={s.source === "Other" ? "muted" : "primary"}
                />
                <span className="w-12 font-medium">
                  {s.leads ? `${s.conversionRate.toFixed(1)}%` : "—"}
                </span>
              </span>
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t border-border bg-surface/60 font-semibold">
          <td className={td}>All sources</td>
          <td className={cn(td, num)}>{formatNumber(total.leads)}</td>
          <td className={cn(td, num)}>{formatNumber(total.conversions)}</td>
          <td className={cn(td, num)}>{formatCurrency(total.revenue)}</td>
          <td className={cn(td, num)}>
            {total.leads ? `${((total.conversions / total.leads) * 100).toFixed(1)}%` : "—"}
          </td>
        </tr>
      </tfoot>
    </table>
  );
}

function SummaryCard({
  icon,
  label,
  value,
  detail,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="flex min-w-0 gap-3 rounded-xl border border-border bg-card p-5">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary [&_svg]:size-4">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
          {label}
        </p>
        <p className="mt-1 truncate text-base font-semibold" title={value}>
          {value}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
      </div>
    </div>
  );
}

const trend = (k: Kpi, unit = "%") =>
  k.change === null ? "" : `${k.change > 0 ? "+" : ""}${k.change}${unit}`;

function Summary({ d, hint }: { d: SalesPerformance; hint: string }) {
  const k = d.kpis;
  const course = d.courses.find((c) => c.revenue > 0);
  const revenue = k.revenue.value;
  // Best source: highest conversion rate among sources with real volume (≥ 8% of leads).
  const floor = Math.max(3, Math.round((d.funnel[0]?.value ?? 0) * 0.08));
  const source =
    [...d.sources]
      .filter((s) => s.leads >= floor)
      .sort((a, b) => b.conversionRate - a.conversionRate)[0] ??
    [...d.sources].sort((a, b) => b.conversions - a.conversions)[0];
  const aovTrend = trend(k.averageOrderValue);
  const rateTrend = trend(k.conversionRate, " pts");
  return (
    <section aria-labelledby="summary-title">
      <h2 id="summary-title" className="mb-3 text-sm font-semibold">
        Summary
      </h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          icon={<Award />}
          label="Best Performing Course"
          value={course ? course.course : "—"}
          detail={
            course
              ? `${formatCurrency(course.revenue)} · ${course.orders} order${course.orders === 1 ? "" : "s"} · ${Math.round((course.revenue / Math.max(1, revenue)) * 100)}% of revenue`
              : "No sales in this period"
          }
        />
        <SummaryCard
          icon={<Megaphone />}
          label="Best Lead Source"
          value={source && source.leads ? source.source : "—"}
          detail={
            source && source.leads
              ? `${source.conversionRate.toFixed(1)}% conversion · ${source.conversions} of ${source.leads} leads`
              : "No leads in this period"
          }
        />
        <SummaryCard
          icon={<ShoppingBag />}
          label="Average Order Value"
          value={formatCurrency(k.averageOrderValue.value)}
          detail={
            aovTrend ? `${aovTrend} ${hint}` : `Across ${formatNumber(k.orders.value)} orders`
          }
        />
        <SummaryCard
          icon={<Percent />}
          label="Conversion Rate"
          value={`${k.conversionRate.value.toFixed(1)}%`}
          detail={`${formatNumber(k.customers.value)} of ${formatNumber(d.funnel[0]?.value ?? 0)} leads became customers${rateTrend ? ` · ${rateTrend}` : ""}`}
        />
      </div>
    </section>
  );
}

export type PerformanceView = "overview" | "courses" | "sources";
const VIEWS: { value: PerformanceView; label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "courses", label: "Courses" },
  { value: "sources", label: "Lead Sources" },
];

export function PerformancePage({
  range,
  view,
  onRangeChange,
  onViewChange,
}: {
  range: PerformanceRange;
  view: PerformanceView;
  onRangeChange: (range: PerformanceRange) => void;
  onViewChange: (view: PerformanceView) => void;
}) {
  const q = useSalesPerformance(range);
  const { rate: COMMISSION_RATE } = useSalesTerms();
  const d = q.data;
  const k = d?.kpis;
  const hint = HINT[range.preset] ?? "vs previous period";
  const label = d?.range.label ?? "";
  const per = d
    ? { hour: "by hour", day: "by day", week: "by week", month: "by month" }[d.range.granularity]
    : "";

  return (
    <PageContainer>
      <PageHeader
        title="Sales Performance"
        description="Analyze your sales activity and conversion performance."
        actions={<PerformanceRangeFilter value={range} onChange={onRangeChange} />}
      />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load your performance"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <div className="space-y-8" aria-busy={q.fetching}>
          <PageViewTabs
            label="Performance views"
            value={view}
            tabs={VIEWS}
            onChange={onViewChange}
          />
          {view === "overview" ? (
            <>
              <section
                aria-label="Key metrics"
                className="grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6"
              >
                <AdminKpiCard
                  label="Revenue"
                  value={formatCurrency(k?.revenue.value ?? 0)}
                  change={k?.revenue.change ?? undefined}
                  hint={k?.revenue.change === null ? label : hint}
                  icon={<TrendingUp />}
                  loading={q.loading}
                  error={q.error}
                />
                <AdminKpiCard
                  label="Orders"
                  value={formatNumber(k?.orders.value ?? 0)}
                  change={k?.orders.change ?? undefined}
                  hint={k?.orders.change === null ? "Refunds excluded" : hint}
                  icon={<ReceiptText />}
                  loading={q.loading}
                  error={q.error}
                />
                <AdminKpiCard
                  label="Customers"
                  value={formatNumber(k?.customers.value ?? 0)}
                  change={k?.customers.change ?? undefined}
                  hint={k?.customers.change === null ? "Leads who bought" : hint}
                  icon={<UserRoundCheck />}
                  loading={q.loading}
                  error={q.error}
                />
                <AdminKpiCard
                  label="Conversion Rate"
                  value={`${(k?.conversionRate.value ?? 0).toFixed(1)}%`}
                  change={k?.conversionRate.change ?? undefined}
                  hint={k?.conversionRate.change === null ? "Leads → customers" : `pts ${hint}`}
                  icon={<Percent />}
                  loading={q.loading}
                  error={q.error}
                />
                <AdminKpiCard
                  label="Average Order Value"
                  value={formatCurrency(k?.averageOrderValue.value ?? 0)}
                  change={k?.averageOrderValue.change ?? undefined}
                  hint={k?.averageOrderValue.change === null ? "Revenue ÷ orders" : hint}
                  icon={<ShoppingBag />}
                  loading={q.loading}
                  error={q.error}
                />
                <AdminKpiCard
                  label="Commission"
                  value={formatCurrency(k?.commission.value ?? 0)}
                  change={k?.commission.change ?? undefined}
                  hint={k?.commission.change === null ? `${COMMISSION_RATE}% of revenue` : hint}
                  icon={<Coins />}
                  loading={q.loading}
                  error={q.error}
                />
              </section>

              <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                <ChartCard
                  title="Revenue Trend"
                  description={`Sales revenue ${per} · ${label}`}
                  total={d ? formatCurrency(d.kpis.revenue.value) : ""}
                  loading={q.loading}
                >
                  <RevenueTrendChart data={d?.series ?? []} />
                </ChartCard>
                <ChartCard
                  title="Orders Trend"
                  description={`Orders ${per}, new vs returning customers`}
                  total={d ? formatNumber(d.kpis.orders.value) : ""}
                  loading={q.loading}
                  legend={
                    <Legend
                      items={[
                        { label: "New customers", color: "var(--color-chart-1)" },
                        { label: "Repeat customers", color: "var(--color-chart-4)" },
                      ]}
                    />
                  }
                >
                  <OrdersTrendChart data={d?.series ?? []} />
                </ChartCard>
                <ChartCard
                  title="Customer Conversion"
                  description={`Leads assigned and how many became customers, ${per}`}
                  total={d ? `${d.kpis.conversionRate.value.toFixed(1)}%` : ""}
                  loading={q.loading}
                  legend={
                    <Legend
                      items={[
                        { label: "Leads", color: "var(--color-chart-5)" },
                        { label: "Customers", color: "var(--color-chart-1)" },
                        { label: "Conversion rate", color: "var(--color-chart-3)", line: true },
                      ]}
                    />
                  }
                >
                  <CustomerConversionChart data={d?.series ?? []} />
                </ChartCard>
                <ChartCard
                  title="Lead Conversion"
                  description={`How far this period's leads got in your pipeline · ${label}`}
                  total={
                    d ? `${formatNumber(d.funnel[d.funnel.length - 1]?.value ?? 0)} converted` : ""
                  }
                  loading={q.loading}
                >
                  {d ? <LeadConversionChart funnel={d.funnel} /> : null}
                </ChartCard>
              </div>

              {d ? <Summary d={d} hint={hint} /> : <Skeleton className="h-32 rounded-xl" />}
            </>
          ) : !d ? (
            <Skeleton className="h-96 rounded-xl" aria-busy="true" />
          ) : view === "courses" ? (
            <TableCard
              id="course-performance"
              title="Course Performance"
              description={`Leads by the course they asked about; orders and revenue by what they bought · ${label}`}
            >
              <CourseTable d={d} />
            </TableCard>
          ) : (
            <TableCard
              id="source-performance"
              title="Lead Source Performance"
              description={`Where your leads came from and how well each source converts · ${label}`}
            >
              <SourceTable d={d} />
            </TableCard>
          )}
        </div>
      )}
    </PageContainer>
  );
}
