import { useId, type ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCurrency, formatNumber } from "@/lib/format";
import type { SeriesPoint } from "@/lib/affiliatePortal";

const axisStyle = { fontSize: 11, fill: "var(--color-muted-foreground)" };
const tooltipStyle = {
  borderRadius: 10,
  border: "1px solid var(--color-border)",
  background: "var(--color-card)",
  color: "var(--color-card-foreground)",
  fontSize: 12,
  boxShadow: "0 8px 24px -12px rgb(0 0 0 / 0.25)",
};
const compactPkr = (v: number) =>
  v >= 1000 ? formatCurrency(v, { compact: true }).replace("PKR ", "") : String(v);

export function ChartCard({
  title,
  description,
  total,
  legend,
  loading,
  children,
}: {
  title: string;
  description: string;
  total?: string;
  legend?: ReactNode;
  loading: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-5 shadow-card"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
        {total ? <p className="tabular text-lg font-semibold">{total}</p> : null}
      </div>
      {legend ? <div className="mt-3">{legend}</div> : null}
      <div className="mt-3 min-h-[240px] flex-1">
        {loading ? <Skeleton className="h-[240px] w-full rounded-lg" /> : children}
      </div>
    </section>
  );
}

export function Legend({ items }: { items: { label: string; color: string; line?: boolean }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          {i.line ? (
            <span className="w-3 border-t-2" style={{ borderColor: i.color }} />
          ) : (
            <span className="h-2 w-3 rounded-sm" style={{ background: i.color }} />
          )}
          {i.label}
        </span>
      ))}
    </div>
  );
}

/** Clicks as bars, conversions as a line on its own axis. */
export function ClicksConversionsChart({ data }: { data: SeriesPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <ComposedChart data={data} margin={{ left: 0, right: 0, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisStyle} minTickGap={18} />
        <YAxis
          yAxisId="clicks"
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          width={40}
          tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v))}
        />
        <YAxis
          yAxisId="conv"
          orientation="right"
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          width={28}
          allowDecimals={false}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          cursor={{ fill: "var(--color-muted)", opacity: 0.5 }}
          formatter={(v: number, name: string) => [formatNumber(v), name]}
        />
        <Bar
          yAxisId="clicks"
          dataKey="clicks"
          name="Clicks"
          fill="var(--color-chart-4)"
          fillOpacity={1}
          radius={[4, 4, 0, 0]}
          maxBarSize={18}
        />
        <Line
          yAxisId="conv"
          type="monotone"
          dataKey="conversions"
          name="Conversions"
          stroke="var(--color-chart-3)"
          strokeWidth={2.25}
          dot={false}
          activeDot={{ r: 4 }}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function CommissionChart({ data }: { data: SeriesPoint[] }) {
  const id = useId().replace(/:/g, "");
  return (
    <ResponsiveContainer width="100%" height={240}>
      <AreaChart data={data} margin={{ left: 0, right: 6, top: 8, bottom: 0 }}>
        <defs>
          <linearGradient id={`comm-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-chart-3)" stopOpacity={0.25} />
            <stop offset="100%" stopColor="var(--color-chart-3)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisStyle} minTickGap={18} />
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          width={44}
          tickFormatter={compactPkr}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          cursor={{ stroke: "var(--color-border)" }}
          formatter={(v: number) => [formatCurrency(v), "Commission"]}
        />
        <Area
          type="monotone"
          dataKey="commission"
          name="Commission"
          stroke="var(--color-chart-3)"
          strokeWidth={2.25}
          fill={`url(#comm-${id})`}
          activeDot={{ r: 4 }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** One metric over time as a soft area — used for the Performance trend charts. */
export function MetricTrendChart({
  data,
  metric,
  label,
  color,
  currency = false,
  height = 200,
}: {
  data: SeriesPoint[];
  metric: "clicks" | "leads" | "conversions" | "revenue" | "commission";
  label: string;
  color: string;
  currency?: boolean;
  height?: number;
}) {
  const id = useId().replace(/:/g, "");
  const fmt = (v: number) => (currency ? formatCurrency(v) : formatNumber(v));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ left: 0, right: 6, top: 8, bottom: 0 }}>
        <defs>
          <linearGradient id={`trend-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.24} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisStyle} minTickGap={20} />
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          width={42}
          allowDecimals={false}
          tickFormatter={(v: number) =>
            currency ? compactPkr(v) : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v)
          }
        />
        <Tooltip
          contentStyle={tooltipStyle}
          cursor={{ stroke: "var(--color-border)" }}
          formatter={(v: number) => [fmt(v), label]}
        />
        <Area
          type="monotone"
          dataKey={metric}
          name={label}
          stroke={color}
          strokeWidth={2.25}
          fill={`url(#trend-${id})`}
          activeDot={{ r: 4 }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Wallet balance (area) with commissions still in validation (dashed line). */
export function WalletBalanceChart({
  data,
}: {
  data: { label: string; balance: number; pending: number }[];
}) {
  const id = useId().replace(/:/g, "");
  return (
    <ResponsiveContainer width="100%" height={260}>
      <ComposedChart data={data} margin={{ left: 0, right: 6, top: 8, bottom: 0 }}>
        <defs>
          <linearGradient id={`wallet-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisStyle} minTickGap={20} />
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          width={44}
          tickFormatter={compactPkr}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          cursor={{ stroke: "var(--color-border)" }}
          formatter={(v: number, name: string) => [formatCurrency(v), name]}
        />
        <Area
          type="stepAfter"
          dataKey="balance"
          name="Wallet balance"
          stroke="var(--color-chart-1)"
          strokeWidth={2.25}
          fill={`url(#wallet-${id})`}
          activeDot={{ r: 4 }}
        />
        <Line
          type="monotone"
          dataKey="pending"
          name="Pending (in validation)"
          stroke="var(--color-chart-4)"
          strokeWidth={1.75}
          strokeDasharray="5 4"
          dot={false}
          activeDot={{ r: 3 }}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function RevenueChart({ data }: { data: SeriesPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} margin={{ left: 0, right: 6, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisStyle} minTickGap={18} />
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          width={44}
          tickFormatter={compactPkr}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          cursor={{ fill: "var(--color-muted)", opacity: 0.5 }}
          formatter={(v: number) => [formatCurrency(v), "Revenue"]}
        />
        <Bar
          dataKey="revenue"
          name="Revenue"
          fill="var(--color-chart-2)"
          radius={[4, 4, 0, 0]}
          maxBarSize={18}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}
