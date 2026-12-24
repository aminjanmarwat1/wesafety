import { useId } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatCurrency, formatNumber } from "@/lib/format";
import type { PerformancePoint, SalesPerformance } from "@/api/sales";

const axis = { fontSize: 11, fill: "var(--color-subtle-foreground)" };
const tooltipStyle = {
  borderRadius: 10,
  border: "1px solid var(--color-border)",
  background: "var(--color-card)",
  color: "var(--color-card-foreground)",
  fontSize: 12,
};
const compact = (v: number) =>
  v >= 1000 ? formatCurrency(v, { compact: true }).replace("PKR ", "") : String(v);
const HEIGHT = 240;

export function RevenueTrendChart({ data }: { data: PerformancePoint[] }) {
  const id = useId().replace(/:/g, "");
  return (
    <ResponsiveContainer width="100%" height={HEIGHT}>
      <AreaChart data={data} margin={{ left: 0, right: 4, top: 8, bottom: 0 }}>
        <defs>
          <linearGradient id={`rev-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.18} />
            <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axis} minTickGap={20} />
        <YAxis tickLine={false} axisLine={false} tick={axis} width={44} tickFormatter={compact} />
        <Tooltip
          contentStyle={tooltipStyle}
          cursor={{ stroke: "var(--color-border)" }}
          formatter={(v: number) => [formatCurrency(v), "Revenue"]}
        />
        <Area
          type="monotone"
          dataKey="revenue"
          name="Revenue"
          stroke="var(--color-chart-1)"
          fill={`url(#rev-${id})`}
          activeDot={{ r: 4 }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** New-customer orders in blue, repeat orders stacked in a lighter blue. */
export function OrdersTrendChart({ data }: { data: PerformancePoint[] }) {
  const rows = data.map((d) => ({ ...d, newOrders: d.orders - d.repeatOrders }));
  return (
    <ResponsiveContainer width="100%" height={HEIGHT}>
      <BarChart data={rows} margin={{ left: 0, right: 4, top: 8, bottom: 0 }} barCategoryGap="28%">
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axis} minTickGap={20} />
        <YAxis tickLine={false} axisLine={false} tick={axis} width={32} allowDecimals={false} />
        <Tooltip
          contentStyle={tooltipStyle}
          cursor={{ fill: "var(--color-surface)" }}
          formatter={(v: number, name: string) => [formatNumber(v), name]}
        />
        <Bar dataKey="newOrders" name="New customers" stackId="o" fill="var(--color-chart-1)" />
        <Bar
          dataKey="repeatOrders"
          name="Repeat customers"
          stackId="o"
          fill="var(--color-chart-4)"
          radius={[3, 3, 0, 0]}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Leads vs customers per period, with the conversion rate as a line. */
export function CustomerConversionChart({ data }: { data: PerformancePoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={HEIGHT}>
      <ComposedChart data={data} margin={{ left: 0, right: 0, top: 8, bottom: 0 }} barGap={2}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axis} minTickGap={20} />
        <YAxis
          yAxisId="count"
          tickLine={false}
          axisLine={false}
          tick={axis}
          width={32}
          allowDecimals={false}
        />
        <YAxis
          yAxisId="rate"
          orientation="right"
          tickLine={false}
          axisLine={false}
          tick={axis}
          width={36}
          domain={[0, 100]}
          tickFormatter={(v: number) => `${v}%`}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          cursor={{ fill: "var(--color-surface)" }}
          formatter={(v: number, name: string) => [
            name === "Conversion rate" ? `${v}%` : formatNumber(v),
            name,
          ]}
        />
        <Bar
          yAxisId="count"
          dataKey="leads"
          name="Leads"
          fill="var(--color-chart-5)"
          radius={[3, 3, 0, 0]}
        />
        <Bar
          yAxisId="count"
          dataKey="customers"
          name="Customers"
          fill="var(--color-chart-1)"
          radius={[3, 3, 0, 0]}
        />
        <Line
          yAxisId="rate"
          type="monotone"
          dataKey="rate"
          name="Conversion rate"
          stroke="var(--color-chart-3)"
          strokeDasharray="4 3"
          dot={false}
          connectNulls
          activeDot={{ r: 3 }}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

/** Where this period's leads got to, stage by stage, with % of all leads. */
export function LeadConversionChart({ funnel }: { funnel: SalesPerformance["funnel"] }) {
  const total = funnel[0]?.value ?? 0;
  const rows = funnel.map((f, i) => ({
    ...f,
    pct: total ? Math.round((f.value / total) * 1000) / 10 : 0,
    // Lighter at the top of the funnel, full blue for the leads who converted.
    opacity: 0.3 + (i / Math.max(1, funnel.length - 1)) * 0.7,
  }));
  return (
    <ResponsiveContainer width="100%" height={HEIGHT}>
      <BarChart
        data={rows}
        layout="vertical"
        margin={{ left: 0, right: 64, top: 4, bottom: 0 }}
        barCategoryGap="22%"
      >
        <XAxis type="number" hide domain={[0, total || 1]} />
        <YAxis
          type="category"
          dataKey="stage"
          tickLine={false}
          axisLine={false}
          tick={{ ...axis, fill: "var(--color-muted-foreground)" }}
          width={76}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          cursor={{ fill: "var(--color-surface)" }}
          formatter={(v: number, _n: string, p: { payload?: { pct: number } }) => [
            `${formatNumber(v)} · ${p.payload?.pct ?? 0}% of leads`,
            "Leads",
          ]}
        />
        <Bar
          dataKey="value"
          radius={[0, 4, 4, 0]}
          background={{ fill: "var(--color-surface)", radius: 4 }}
        >
          <LabelList
            dataKey="value"
            position="right"
            className="tabular"
            formatter={(v: number) => formatNumber(v)}
            // Labels would otherwise inherit the fading bar opacity.
            style={{
              fontSize: 11,
              fill: "var(--color-foreground)",
              fillOpacity: 1,
              fontWeight: 600,
            }}
          />
          {rows.map((r) => (
            <Cell key={r.stage} fill="var(--color-chart-1)" fillOpacity={r.opacity} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
