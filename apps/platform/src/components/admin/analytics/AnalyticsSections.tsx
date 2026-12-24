import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Banknote,
  BookOpen,
  Coins,
  GraduationCap,
  ShoppingCart,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataCard } from "@/components/common/StatCard";
import { cn } from "@/lib/utils";
import type { AnalyticsResult, Metric } from "@/api/analytics";
import { AdminKpiCard } from "../dashboard/AdminKpiCard";
import {
  CompareBars,
  CompareLegend,
  Funnel,
  StackedTrendChart,
  TargetBars,
  TrendChart,
} from "./AnalyticsCharts";
import { formatMetric, type AnalyticsSection } from "./analyticsMeta";

const METRIC_ICONS = [Banknote, ShoppingCart, Users, GraduationCap, Coins, BookOpen];

function MetricRow({
  metrics,
  showPrevious,
  cols = 4,
}: {
  metrics: Metric[];
  showPrevious: boolean;
  cols?: 4 | 5;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-4 sm:grid-cols-2",
        cols === 5 ? "lg:grid-cols-3 xl:grid-cols-5" : "xl:grid-cols-4",
      )}
    >
      {metrics.map((m, i) => {
        const Icon = METRIC_ICONS[i] ?? Banknote;
        return (
          <AdminKpiCard
            key={m.label}
            label={m.label}
            value={formatMetric(m.value, m.format)}
            change={showPrevious && m.change !== null ? m.change : undefined}
            invertTrend={m.invert ?? false}
            hint={
              showPrevious && m.previous !== null
                ? `vs ${formatMetric(m.previous, m.format)}`
                : m.hint
            }
            icon={<Icon className="size-4" />}
          />
        );
      })}
    </div>
  );
}

function ChartCard({
  title,
  description,
  showPrevious,
  onOpen,
  className,
  legend = true,
  children,
}: {
  title: string;
  description: string;
  showPrevious: boolean;
  onOpen?: () => void;
  className?: string;
  legend?: boolean;
  children: ReactNode;
}) {
  return (
    <DataCard
      title={title}
      description={description}
      className={cn("min-w-0", className)}
      actions={
        onOpen ? (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 text-xs"
            onClick={onOpen}
            aria-label={`Open ${title}`}
          >
            Details
            <ArrowRight className="size-3.5" />
          </Button>
        ) : undefined
      }
    >
      {legend ? (
        <div className="mb-3">
          <CompareLegend showPrevious={showPrevious} />
        </div>
      ) : null}
      {children}
    </DataCard>
  );
}

const th = "whitespace-nowrap px-3 py-3 text-left font-semibold";
const td = "px-3 py-2.5";
const linkCls =
  "rounded-sm font-medium outline-none hover:text-primary hover:underline focus-visible:underline";

function DeltaCell({ current, previous }: { current: number; previous: number | null }) {
  if (previous === null) return <span className="text-muted-foreground">—</span>;
  if (previous === 0)
    return current ? (
      <span className="text-success">New</span>
    ) : (
      <span className="text-muted-foreground">—</span>
    );
  const c = ((current - previous) / previous) * 100;
  return (
    <span className={cn("tabular font-medium", c >= 0 ? "text-success" : "text-destructive")}>
      {c > 0 ? "+" : ""}
      {c.toFixed(0)}%
    </span>
  );
}

function TableCard({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <DataCard title={title} description={description} padded={false} className="min-w-0">
      <div className="relative overflow-x-auto scrollbar-slim">
        <table className="w-full min-w-[680px] text-sm">{children}</table>
      </div>
    </DataCard>
  );
}

const Head = ({ cols }: { cols: { label: string; right?: boolean }[] }) => (
  <thead>
    <tr className="border-b border-border bg-surface/60 text-xs uppercase tracking-wide text-muted-foreground">
      {cols.map((c, i) => (
        <th
          key={c.label}
          scope="col"
          className={cn(
            th,
            c.right && "text-right",
            i === 0 && "pl-5",
            i === cols.length - 1 && "pr-5",
          )}
        >
          {c.label}
        </th>
      ))}
    </tr>
  </thead>
);

// --- Overview ------------------------------------------------------------------------

export function Overview({
  data,
  showPrevious,
  onOpen,
}: {
  data: AnalyticsResult;
  showPrevious: boolean;
  onOpen: (s: AnalyticsSection) => void;
}) {
  return (
    <div className="space-y-5">
      <MetricRow metrics={data.headline} showPrevious={showPrevious} cols={5} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <ChartCard
          title="Revenue Trend"
          description="Net revenue"
          showPrevious={showPrevious}
          onOpen={() => onOpen("revenue")}
          className="xl:col-span-2"
        >
          <TrendChart
            data={data.revenue.trend}
            format="currency"
            showPrevious={showPrevious}
            height={240}
          />
        </ChartCard>
        <ChartCard
          title="Student Growth"
          description="New students joining"
          showPrevious={showPrevious}
          onOpen={() => onOpen("students")}
        >
          <TrendChart
            data={data.students.growth}
            format="number"
            showPrevious={showPrevious}
            variant="bar"
            height={200}
            compact
          />
        </ChartCard>
        <ChartCard
          title="Enrollment Trend"
          description="New enrollments"
          showPrevious={showPrevious}
          onOpen={() => onOpen("courses")}
        >
          <TrendChart
            data={data.courses.enrollments}
            format="number"
            showPrevious={showPrevious}
            variant="line"
            height={200}
            compact
          />
        </ChartCard>
        <ChartCard
          title="Course Performance"
          description="Top courses by net revenue"
          showPrevious={showPrevious}
          onOpen={() => onOpen("courses")}
        >
          <CompareBars
            items={data.courses.performance
              .slice(0, 5)
              .map((c) => ({ label: c.course, current: c.revenue, previous: c.previousRevenue }))}
            format="currency"
            showPrevious={showPrevious}
          />
        </ChartCard>
        <ChartCard
          title="Affiliate Conversion"
          description="Paid orders per 100 link clicks"
          showPrevious={showPrevious}
          onOpen={() => onOpen("affiliates")}
        >
          <TrendChart
            data={data.affiliates.conversion}
            format="percent"
            showPrevious={showPrevious}
            variant="line"
            height={200}
            compact
          />
        </ChartCard>
        <ChartCard
          title="Sales Agent Performance"
          description="Revenue against target · marker = target"
          showPrevious={showPrevious}
          onOpen={() => onOpen("agents")}
          legend={false}
        >
          <TargetBars rows={data.agents.performance.slice(0, 5)} />
        </ChartCard>
        <ChartCard
          title="Commission Trend"
          description="Affiliates and sales agents"
          showPrevious={showPrevious}
          onOpen={() => onOpen("commissions")}
          legend={false}
        >
          <CommissionLegend showPrevious={showPrevious} />
          <StackedTrendChart
            data={data.commissions.trend}
            keys={COMMISSION_KEYS}
            format="currency"
            showPrevious={showPrevious}
            height={200}
            compact
          />
        </ChartCard>
      </div>
    </div>
  );
}

const COMMISSION_KEYS = [
  { key: "affiliate", label: "Affiliates", color: "var(--color-chart-5)" },
  { key: "agent", label: "Sales agents", color: "var(--color-chart-2)" },
];

function CommissionLegend({ showPrevious }: { showPrevious: boolean }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {COMMISSION_KEYS.map((k) => (
        <span key={k.key} className="inline-flex items-center gap-1.5">
          <span className="h-2 w-3 rounded-sm" style={{ background: k.color }} />
          {k.label}
        </span>
      ))}
      {showPrevious ? (
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 border-t-2 border-dashed border-muted-foreground" />
          Previous period (total)
        </span>
      ) : null}
    </div>
  );
}

// --- Sections ------------------------------------------------------------------------

export function RevenueSection({
  data,
  showPrevious,
}: {
  data: AnalyticsResult;
  showPrevious: boolean;
}) {
  const r = data.revenue;
  return (
    <div className="space-y-5">
      <MetricRow metrics={r.metrics} showPrevious={showPrevious} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <ChartCard
          title="Revenue Trend"
          description="Net revenue after refunds"
          showPrevious={showPrevious}
          className="xl:col-span-2"
        >
          <TrendChart data={r.trend} format="currency" showPrevious={showPrevious} height={280} />
        </ChartCard>
        <ChartCard
          title="By channel"
          description="Where revenue came from"
          showPrevious={showPrevious}
        >
          <CompareBars items={r.byChannel} format="currency" showPrevious={showPrevious} />
        </ChartCard>
      </div>
      <ChartCard
        title="By course"
        description="Top courses by net revenue"
        showPrevious={showPrevious}
      >
        <CompareBars items={r.byCourse} format="currency" showPrevious={showPrevious} />
      </ChartCard>
    </div>
  );
}

export function StudentsSection({
  data,
  showPrevious,
}: {
  data: AnalyticsResult;
  showPrevious: boolean;
}) {
  const s = data.students;
  const total = s.growth.at(-1)?.total ?? 0;
  return (
    <div className="space-y-5">
      <MetricRow metrics={s.metrics} showPrevious={showPrevious} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <ChartCard
          title="Student Growth"
          description={`New students · ${total.toLocaleString("en-US")} in total at period end`}
          showPrevious={showPrevious}
          className="xl:col-span-2"
        >
          <TrendChart
            data={s.growth}
            format="number"
            showPrevious={showPrevious}
            variant="bar"
            height={280}
          />
        </ChartCard>
        <ChartCard
          title="How they joined"
          description="New students by source"
          showPrevious={showPrevious}
        >
          <CompareBars items={s.bySource} format="number" showPrevious={showPrevious} />
        </ChartCard>
      </div>
    </div>
  );
}

export function CoursesSection({
  data,
  showPrevious,
}: {
  data: AnalyticsResult;
  showPrevious: boolean;
}) {
  const c = data.courses;
  return (
    <div className="space-y-5">
      <MetricRow metrics={c.metrics} showPrevious={showPrevious} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <ChartCard
          title="Enrollment Trend"
          description="New enrollments"
          showPrevious={showPrevious}
          className="xl:col-span-2"
        >
          <TrendChart
            data={c.enrollments}
            format="number"
            showPrevious={showPrevious}
            variant="line"
            height={280}
          />
        </ChartCard>
        <ChartCard title="Course Performance" description="Net revenue" showPrevious={showPrevious}>
          <CompareBars
            items={c.performance
              .slice(0, 6)
              .map((x) => ({ label: x.course, current: x.revenue, previous: x.previousRevenue }))}
            format="currency"
            showPrevious={showPrevious}
          />
        </ChartCard>
      </div>
      <TableCard title="Courses" description="Revenue, orders, enrollments and completion">
        <Head
          cols={[
            { label: "Course" },
            { label: "Revenue", right: true },
            { label: "Change", right: true },
            { label: "Orders", right: true },
            { label: "Enrollments", right: true },
            { label: "Completion", right: true },
          ]}
        />
        <tbody>
          {c.performance.map((x) => (
            <tr key={x.id} className="border-b border-border/70 last:border-0">
              <td className={cn(td, "pl-5")}>
                <Link to="/admin/courses/$id" params={{ id: x.id }} className={linkCls}>
                  {x.course}
                </Link>
              </td>
              <td className={cn(td, "tabular text-right font-semibold")}>
                {formatMetric(x.revenue, "currency")}
              </td>
              <td className={cn(td, "text-right")}>
                {showPrevious ? (
                  <DeltaCell current={x.revenue} previous={x.previousRevenue} />
                ) : (
                  "—"
                )}
              </td>
              <td className={cn(td, "tabular text-right")}>{x.orders}</td>
              <td className={cn(td, "tabular text-right")}>{x.enrollments}</td>
              <td className={cn(td, "tabular pr-5 text-right")}>{x.completionRate.toFixed(0)}%</td>
            </tr>
          ))}
          {c.performance.length === 0 ? (
            <tr>
              <td colSpan={6} className="py-8 text-center text-muted-foreground">
                No course activity for these filters.
              </td>
            </tr>
          ) : null}
        </tbody>
      </TableCard>
    </div>
  );
}

export function OrdersSection({
  data,
  showPrevious,
}: {
  data: AnalyticsResult;
  showPrevious: boolean;
}) {
  const o = data.orders;
  return (
    <div className="space-y-5">
      <MetricRow metrics={o.metrics} showPrevious={showPrevious} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <ChartCard
          title="Orders placed"
          description="All orders created"
          showPrevious={showPrevious}
          className="xl:col-span-2"
        >
          <TrendChart
            data={o.trend}
            format="number"
            showPrevious={showPrevious}
            variant="bar"
            height={280}
          />
        </ChartCard>
        <ChartCard
          title="Order status"
          description="Orders placed, by current status"
          showPrevious={showPrevious}
        >
          <CompareBars items={o.statusMix} format="number" showPrevious={showPrevious} />
        </ChartCard>
      </div>
      <ChartCard
        title="Payment methods"
        description="Paid orders by method"
        showPrevious={showPrevious}
      >
        <CompareBars items={o.byMethod} format="number" showPrevious={showPrevious} />
      </ChartCard>
    </div>
  );
}

export function AffiliatesSection({
  data,
  showPrevious,
}: {
  data: AnalyticsResult;
  showPrevious: boolean;
}) {
  const a = data.affiliates;
  return (
    <div className="space-y-5">
      <MetricRow metrics={a.metrics} showPrevious={showPrevious} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <ChartCard
          title="Affiliate Conversion"
          description="Paid orders per 100 referral-link clicks"
          showPrevious={showPrevious}
          className="xl:col-span-2"
        >
          <TrendChart
            data={a.conversion}
            format="percent"
            showPrevious={showPrevious}
            variant="line"
            height={280}
          />
        </ChartCard>
        <ChartCard
          title="Funnel"
          description="From click to paid order"
          showPrevious={showPrevious}
          legend={false}
        >
          <Funnel stages={a.funnel} showPrevious={showPrevious} />
        </ChartCard>
      </div>
      <TableCard title="Affiliates" description="Clicks, orders and revenue in the period">
        <Head
          cols={[
            { label: "Affiliate" },
            { label: "Clicks", right: true },
            { label: "Orders", right: true },
            { label: "Conversion", right: true },
            { label: "Revenue", right: true },
            { label: "Change", right: true },
          ]}
        />
        <tbody>
          {a.top.map((x) => (
            <tr key={x.id} className="border-b border-border/70 last:border-0">
              <td className={cn(td, "pl-5")}>
                <Link to="/admin/affiliates/$id" params={{ id: x.id }} className={linkCls}>
                  {x.name}
                </Link>
              </td>
              <td className={cn(td, "tabular text-right")}>{x.clicks.toLocaleString("en-US")}</td>
              <td className={cn(td, "tabular text-right")}>{x.orders}</td>
              <td className={cn(td, "tabular text-right")}>{x.conversion.toFixed(2)}%</td>
              <td className={cn(td, "tabular text-right font-semibold")}>
                {formatMetric(x.revenue, "currency")}
              </td>
              <td className={cn(td, "pr-5 text-right")}>
                {showPrevious ? (
                  <DeltaCell current={x.revenue} previous={x.previousRevenue} />
                ) : (
                  "—"
                )}
              </td>
            </tr>
          ))}
          {a.top.length === 0 ? (
            <tr>
              <td colSpan={6} className="py-8 text-center text-muted-foreground">
                No affiliate activity for these filters.
              </td>
            </tr>
          ) : null}
        </tbody>
      </TableCard>
    </div>
  );
}

export function AgentsSection({
  data,
  showPrevious,
}: {
  data: AnalyticsResult;
  showPrevious: boolean;
}) {
  const g = data.agents;
  return (
    <div className="space-y-5">
      <MetricRow metrics={g.metrics} showPrevious={showPrevious} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <ChartCard
          title="Agent revenue"
          description="Net revenue from agent sales"
          showPrevious={showPrevious}
          className="xl:col-span-2"
        >
          <TrendChart data={g.trend} format="currency" showPrevious={showPrevious} height={280} />
        </ChartCard>
        <ChartCard
          title="Sales Agent Performance"
          description="Revenue against target · marker = target"
          showPrevious={showPrevious}
          legend={false}
        >
          <TargetBars rows={g.performance.slice(0, 8)} />
        </ChartCard>
      </div>
      <TableCard title="Sales agents" description="Targets are scaled to the length of the period">
        <Head
          cols={[
            { label: "Agent" },
            { label: "Revenue", right: true },
            { label: "Change", right: true },
            { label: "Target", right: true },
            { label: "Attainment", right: true },
            { label: "Deals", right: true },
            { label: "New leads", right: true },
            { label: "Win rate", right: true },
          ]}
        />
        <tbody>
          {g.performance.map((x) => (
            <tr key={x.id} className="border-b border-border/70 last:border-0">
              <td className={cn(td, "pl-5")}>
                <Link to="/admin/sales-agents/$id" params={{ id: x.id }} className={linkCls}>
                  {x.name}
                </Link>
              </td>
              <td className={cn(td, "tabular text-right font-semibold")}>
                {formatMetric(x.revenue, "currency")}
              </td>
              <td className={cn(td, "text-right")}>
                {showPrevious ? (
                  <DeltaCell current={x.revenue} previous={x.previousRevenue} />
                ) : (
                  "—"
                )}
              </td>
              <td className={cn(td, "tabular text-right text-muted-foreground")}>
                {formatMetric(x.target, "currency")}
              </td>
              <td
                className={cn(td, "tabular text-right", x.attainment >= 100 ? "text-success" : "")}
              >
                {x.attainment.toFixed(0)}%
              </td>
              <td className={cn(td, "tabular text-right")}>{x.deals}</td>
              <td className={cn(td, "tabular text-right")}>{x.leads}</td>
              <td className={cn(td, "tabular pr-5 text-right")}>{x.winRate.toFixed(0)}%</td>
            </tr>
          ))}
          {g.performance.length === 0 ? (
            <tr>
              <td colSpan={8} className="py-8 text-center text-muted-foreground">
                No sales agent activity for these filters.
              </td>
            </tr>
          ) : null}
        </tbody>
      </TableCard>
    </div>
  );
}

export function CommissionsSection({
  data,
  showPrevious,
}: {
  data: AnalyticsResult;
  showPrevious: boolean;
}) {
  const c = data.commissions;
  return (
    <div className="space-y-5">
      <MetricRow metrics={c.metrics} showPrevious={showPrevious} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <ChartCard
          title="Commission Trend"
          description="Commission earned on paid orders"
          showPrevious={showPrevious}
          className="xl:col-span-2"
          legend={false}
        >
          <CommissionLegend showPrevious={showPrevious} />
          <StackedTrendChart
            data={c.trend}
            keys={COMMISSION_KEYS}
            format="currency"
            showPrevious={showPrevious}
            height={280}
          />
        </ChartCard>
        <ChartCard
          title="By status"
          description="Commission on orders paid in the period"
          showPrevious={showPrevious}
        >
          <CompareBars items={c.byStatus} format="currency" showPrevious={showPrevious} />
        </ChartCard>
      </div>
    </div>
  );
}
