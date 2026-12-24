import {
  Area,
  AreaChart,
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
import type { TrendPoint } from "@/api/analytics";
import { formatCurrency, formatNumber } from "@/lib/format";

// Same axis/tooltip treatment as the Super Admin revenue charts.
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
const CHART_HEIGHT = 250;

const compactNumber = (value: number) =>
  new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);

const grid = <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />;

const xAxis = (
  <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisStyle} minTickGap={16} />
);

export function RegistrationTrendChart({ data }: { data: TrendPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
      <AreaChart data={data} margin={{ left: 0, right: 4, top: 8, bottom: 0 }}>
        <defs>
          <linearGradient id="adminRegistrationFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        {grid}
        {xAxis}
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          width={36}
          allowDecimals={false}
        />
        <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => formatNumber(value)} />
        <Area
          type="monotone"
          dataKey="registrations"
          name="New students"
          stroke="var(--color-chart-1)"
          strokeWidth={2}
          fill="url(#adminRegistrationFill)"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function EnrollmentTrendChart({ data }: { data: TrendPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
      <BarChart data={data} margin={{ left: 0, right: 4, top: 8, bottom: 0 }}>
        {grid}
        {xAxis}
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          width={36}
          allowDecimals={false}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          cursor={{ fill: "var(--color-surface)" }}
          formatter={(value: number) => formatNumber(value)}
        />
        <Legend iconType="circle" wrapperStyle={legendStyle} />
        <Bar
          dataKey="enrollments"
          name="Enrollments"
          fill="var(--color-chart-2)"
          radius={[4, 4, 0, 0]}
          maxBarSize={28}
        />
        <Bar
          dataKey="completions"
          name="Completions"
          fill="var(--color-chart-3)"
          radius={[4, 4, 0, 0]}
          maxBarSize={28}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function SalesOverviewChart({ data }: { data: TrendPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
      <ComposedChart data={data} margin={{ left: 0, right: 4, top: 8, bottom: 0 }}>
        {grid}
        {xAxis}
        <YAxis
          yAxisId="revenue"
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          width={52}
          tickFormatter={compactNumber}
        />
        <YAxis
          yAxisId="orders"
          orientation="right"
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          width={32}
          allowDecimals={false}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          cursor={{ fill: "var(--color-surface)" }}
          formatter={(value: number, name: string) =>
            name === "Revenue" ? formatCurrency(value) : formatNumber(value)
          }
        />
        <Legend iconType="circle" wrapperStyle={legendStyle} />
        <Bar
          yAxisId="revenue"
          dataKey="revenue"
          name="Revenue"
          fill="var(--color-chart-4)"
          radius={[4, 4, 0, 0]}
          maxBarSize={28}
        />
        <Line
          yAxisId="orders"
          type="monotone"
          dataKey="orders"
          name="Orders"
          stroke="var(--color-chart-4)"
          strokeWidth={2}
          dot={false}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function AffiliateConversionChart({ data }: { data: TrendPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
      <AreaChart data={data} margin={{ left: 0, right: 4, top: 8, bottom: 0 }}>
        <defs>
          <linearGradient id="adminSignupFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-chart-5)" stopOpacity={0.22} />
            <stop offset="100%" stopColor="var(--color-chart-5)" stopOpacity={0.02} />
          </linearGradient>
          <linearGradient id="adminConversionFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-chart-3)" stopOpacity={0.3} />
            <stop offset="100%" stopColor="var(--color-chart-3)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        {grid}
        {xAxis}
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          width={36}
          allowDecimals={false}
        />
        <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => formatNumber(value)} />
        <Legend iconType="circle" wrapperStyle={legendStyle} />
        <Area
          type="monotone"
          dataKey="signups"
          name="Referred sign-ups"
          stroke="var(--color-chart-5)"
          strokeWidth={2}
          fill="url(#adminSignupFill)"
        />
        <Area
          type="monotone"
          dataKey="conversions"
          name="Paid conversions"
          stroke="var(--color-chart-3)"
          strokeWidth={2}
          fill="url(#adminConversionFill)"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
