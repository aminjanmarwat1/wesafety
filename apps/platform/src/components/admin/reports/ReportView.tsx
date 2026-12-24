import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3, Coins, Gauge, Hash, Wallet } from "lucide-react";
import { DataCard } from "@/components/common/StatCard";
import { EmptyState } from "@/components/common/states";
import type { ReportFilters, ReportResult } from "@/api/reports";
import { AdminKpiCard } from "../dashboard/AdminKpiCard";
import { ReportTableCard } from "./ReportTableCard";
import { compactValue, formatValue } from "./reportMeta";

const axisStyle = { fontSize: 12, fill: "var(--color-muted-foreground)" };
const KPI_ICONS = [Wallet, Hash, Gauge, Coins];

export function ReportView({ report, filters }: { report: ReportResult; filters: ReportFilters }) {
  const { trend } = report;
  const hasTrend = trend.data.some((d) => trend.series.some((s) => Number(d[s.key] ?? 0) !== 0));
  const allTime = report.period === "All time";

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {report.kpis.map((k, i) => {
          const Icon = KPI_ICONS[i] ?? BarChart3;
          return (
            <AdminKpiCard
              key={k.label}
              label={k.label}
              value={formatValue(k.value, k.format)}
              change={k.change ?? undefined}
              invertTrend={k.invert ?? false}
              hint={k.change !== null ? `${k.hint} · vs previous period` : k.hint}
              icon={<Icon className="size-4" />}
            />
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <DataCard
          title={trend.title}
          description={allTime ? `${trend.description} · last 12 months` : trend.description}
          className="min-w-0 xl:col-span-2"
        >
          {hasTrend ? (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={trend.data} margin={{ left: 0, right: 4, top: 8, bottom: 0 }}>
                <CartesianGrid
                  vertical={false}
                  stroke="var(--color-border)"
                  strokeDasharray="3 3"
                />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  tick={axisStyle}
                  minTickGap={12}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tick={axisStyle}
                  width={52}
                  tickFormatter={(v: number) => compactValue(v, "number")}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: 10,
                    border: "1px solid var(--color-border)",
                    background: "var(--color-card)",
                    color: "var(--color-card-foreground)",
                    fontSize: 12,
                  }}
                  formatter={(v: number) => formatValue(v, trend.format)}
                />
                <Legend
                  wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
                  iconType="circle"
                  iconSize={8}
                />
                {trend.series.map((s, i) => (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    name={s.label}
                    fill={s.color}
                    maxBarSize={s.stack ? 28 : 20}
                    {...(s.stack ? { stackId: s.stack } : {})}
                    radius={!s.stack || i === trend.series.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <EmptyState
              icon={<BarChart3 className="size-5" />}
              title="No activity in this period"
              description="Try a wider date range or fewer filters."
            />
          )}
        </DataCard>
        {report.breakdowns[0] ? <Breakdown b={report.breakdowns[0]} /> : null}
      </div>

      {report.breakdowns.length > 1 ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {report.breakdowns.slice(1).map((b) => (
            <Breakdown key={b.title} b={b} />
          ))}
        </div>
      ) : null}

      {report.tables.map((t) => (
        <ReportTableCard
          key={`${report.type}-${t.id}-${JSON.stringify(filters)}`}
          table={t}
          type={report.type}
          filters={filters}
        />
      ))}
    </div>
  );
}

function Breakdown({ b }: { b: ReportResult["breakdowns"][number] }) {
  const total = b.items.reduce((s, i) => s + i.value, 0);
  const max = Math.max(1, ...b.items.map((i) => i.value));
  return (
    <DataCard title={b.title} description={b.description} className="min-w-0">
      {b.items.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No data for these filters.</p>
      ) : (
        <ul className="space-y-3">
          {b.items.map((i) => (
            <li key={i.label}>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate" title={i.label}>
                  {i.label}
                </span>
                <span className="shrink-0 text-right">
                  <span className="tabular font-semibold">{formatValue(i.value, b.format)}</span>
                  <span className="tabular ml-2 text-xs text-muted-foreground">
                    {total ? `${((i.value / total) * 100).toFixed(0)}%` : ""}
                  </span>
                </span>
              </div>
              <div className="mt-1.5 h-1.5 rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${(i.value / max) * 100}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </DataCard>
  );
}
