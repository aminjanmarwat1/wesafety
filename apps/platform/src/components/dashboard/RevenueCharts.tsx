import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ChannelSlice, RevenuePoint } from "@/api/analytics";
import { formatCurrency } from "@/lib/format";

const axisStyle = { fontSize: 12, fill: "var(--color-muted-foreground)" };

const tooltipStyle = {
  borderRadius: 10,
  border: "1px solid var(--color-border)",
  background: "var(--color-card)",
  color: "var(--color-card-foreground)",
  fontSize: 12,
  boxShadow: "var(--shadow-menu)",
};

export function RevenueAreaChart({ data }: { data: RevenuePoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <AreaChart data={data} margin={{ left: 4, right: 4, top: 8, bottom: 0 }}>
        <defs>
          <linearGradient id="revenueFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.16} />
            <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <XAxis dataKey="month" tickLine={false} axisLine={false} tick={axisStyle} />
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          width={64}
          tickFormatter={(value: number) =>
            formatCurrency(value, { compact: true }).replace("PKR ", "")
          }
        />
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(value: number) => formatCurrency(value)}
          labelStyle={{ color: "var(--color-muted-foreground)" }}
        />
        <Area
          type="monotone"
          dataKey="revenue"
          name="Revenue"
          stroke="var(--color-chart-1)"
          strokeWidth={2}
          fill="url(#revenueFill)"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function CommissionBarChart({ data }: { data: RevenuePoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={data} margin={{ left: 4, right: 4, top: 8, bottom: 0 }}>
        <XAxis dataKey="month" tickLine={false} axisLine={false} tick={axisStyle} />
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          width={64}
          tickFormatter={(value: number) =>
            formatCurrency(value, { compact: true }).replace("PKR ", "")
          }
        />
        <Tooltip
          contentStyle={tooltipStyle}
          cursor={{ fill: "var(--color-surface)" }}
          formatter={(value: number) => formatCurrency(value)}
        />
        <Bar
          dataKey="commission"
          name="Commission"
          fill="var(--color-chart-2)"
          radius={[4, 4, 0, 0]}
          maxBarSize={28}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

const sliceColors = [
  "var(--color-chart-1)",
  "var(--color-chart-2)",
  "var(--color-chart-3)",
  "var(--color-chart-4)",
];

export function ChannelMixChart({ data }: { data: ChannelSlice[] }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <PieChart>
        <Pie
          data={data}
          dataKey="value"
          nameKey="name"
          innerRadius={62}
          outerRadius={84}
          paddingAngle={2}
        >
          {data.map((slice, index) => (
            <Cell
              key={slice.name}
              fill={sliceColors[index % sliceColors.length]}
              stroke="var(--color-card)"
            />
          ))}
        </Pie>
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
        <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => `${value}%`} />
      </PieChart>
    </ResponsiveContainer>
  );
}
