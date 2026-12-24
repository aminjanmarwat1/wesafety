import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatCurrency, formatNumber } from "@/lib/format";
import type { PerformanceSeriesPoint as PerformancePoint } from "@/api/affiliates";

// Same axis/tooltip treatment as the dashboard charts.
const axisStyle = { fontSize: 12, fill: "var(--color-muted-foreground)" };
const tooltipStyle = {
  borderRadius: 10,
  border: "1px solid var(--color-border)",
  background: "var(--color-card)",
  color: "var(--color-card-foreground)",
  fontSize: 12,
  boxShadow: "var(--shadow-menu)",
};
const legendStyle = { fontSize: 12, paddingTop: 8 };
const HEIGHT = 260;
const compact = (value: number) =>
  new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);

export function TrafficChart({ data }: { data: PerformancePoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={HEIGHT}>
      <ComposedChart data={data} margin={{ left: 0, right: 4, top: 8, bottom: 0 }}>
        <defs>
          <linearGradient id="affiliateClicksFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.25} />
            <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisStyle} minTickGap={16} />
        <YAxis
          yAxisId="clicks"
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          width={40}
          tickFormatter={compact}
          allowDecimals={false}
        />
        <YAxis
          yAxisId="leads"
          orientation="right"
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          width={32}
          allowDecimals={false}
        />
        <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => formatNumber(value)} />
        <Legend wrapperStyle={legendStyle} iconType="circle" iconSize={8} />
        <Area
          yAxisId="clicks"
          type="monotone"
          dataKey="clicks"
          name="Clicks"
          stroke="var(--color-chart-1)"
          strokeWidth={2}
          fill="url(#affiliateClicksFill)"
        />
        <Line
          yAxisId="leads"
          type="monotone"
          dataKey="signups"
          name="Sign-ups"
          stroke="var(--color-chart-3)"
          strokeWidth={2}
          dot={false}
        />
        <Bar
          yAxisId="leads"
          dataKey="conversions"
          name="Conversions"
          fill="var(--color-chart-2)"
          radius={[4, 4, 0, 0]}
          maxBarSize={18}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function EarningsChart({ data }: { data: PerformancePoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={HEIGHT}>
      <BarChart data={data} margin={{ left: 0, right: 4, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisStyle} minTickGap={16} />
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          width={44}
          tickFormatter={compact}
        />
        <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => formatCurrency(value)} />
        <Legend wrapperStyle={legendStyle} iconType="circle" iconSize={8} />
        <Bar
          dataKey="revenue"
          name="Revenue"
          fill="var(--color-chart-1)"
          radius={[4, 4, 0, 0]}
          maxBarSize={22}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}
