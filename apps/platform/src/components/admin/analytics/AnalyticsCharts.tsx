import { useId } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "@/lib/utils";
import type { CompareItem, ComparePoint, MetricFormat } from "@/api/analytics";
import { CURRENT_COLOR, PREVIOUS_COLOR, compactMetric, formatMetric } from "./analyticsMeta";

const axisStyle = { fontSize: 11, fill: "var(--color-muted-foreground)" };
const tooltipStyle = {
  borderRadius: 10,
  border: "1px solid var(--color-border)",
  background: "var(--color-card)",
  color: "var(--color-card-foreground)",
  fontSize: 12,
  boxShadow: "0 8px 24px -12px rgb(0 0 0 / 0.25)",
};

export function CompareLegend({
  showPrevious,
  current = "Current period",
  previous = "Previous period",
}: {
  showPrevious: boolean;
  current?: string;
  previous?: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2 w-3 rounded-sm" style={{ background: CURRENT_COLOR }} />
        {current}
      </span>
      {showPrevious ? (
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 border-t-2 border-dashed" style={{ borderColor: PREVIOUS_COLOR }} />
          {previous}
        </span>
      ) : null}
    </div>
  );
}

/** Current period as a filled area (or bars), the comparison period as a dashed line. */
export function TrendChart({
  data,
  format,
  showPrevious,
  variant = "area",
  height = 260,
  compact = false,
}: {
  data: ComparePoint[];
  format: MetricFormat;
  showPrevious: boolean;
  variant?: "area" | "bar" | "line";
  height?: number;
  compact?: boolean;
}) {
  const id = useId().replace(/:/g, "");
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ left: 0, right: 6, top: 8, bottom: 0 }}>
        <defs>
          <linearGradient id={`fill-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={CURRENT_COLOR} stopOpacity={0.22} />
            <stop offset="100%" stopColor={CURRENT_COLOR} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          minTickGap={compact ? 28 : 16}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          width={compact ? 40 : 54}
          tickFormatter={(v: number) => compactMetric(v, format).replace("PKR ", "")}
          hide={compact}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(v: number, name: string) => [formatMetric(v, format), name]}
          cursor={{ stroke: "var(--color-border)" }}
        />
        {variant === "bar" ? (
          <Bar
            dataKey="current"
            name="Current period"
            fill={CURRENT_COLOR}
            radius={[4, 4, 0, 0]}
            maxBarSize={22}
          />
        ) : variant === "line" ? (
          <Line
            type="monotone"
            dataKey="current"
            name="Current period"
            stroke={CURRENT_COLOR}
            strokeWidth={2.25}
            dot={false}
            activeDot={{ r: 4 }}
          />
        ) : (
          <Area
            type="monotone"
            dataKey="current"
            name="Current period"
            stroke={CURRENT_COLOR}
            strokeWidth={2.25}
            fill={`url(#fill-${id})`}
            activeDot={{ r: 4 }}
          />
        )}
        {showPrevious ? (
          <Line
            type="monotone"
            dataKey="previous"
            name="Previous period"
            stroke={PREVIOUS_COLOR}
            strokeOpacity={0.7}
            strokeWidth={1.5}
            strokeDasharray="5 4"
            dot={false}
            activeDot={{ r: 3 }}
          />
        ) : null}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

/** Stacked bars for the current period plus the comparison total as a dashed line. */
export function StackedTrendChart({
  data,
  keys,
  format,
  showPrevious,
  height = 260,
  compact = false,
}: {
  data: (ComparePoint & Record<string, number | string | null>)[];
  keys: { key: string; label: string; color: string }[];
  format: MetricFormat;
  showPrevious: boolean;
  height?: number;
  compact?: boolean;
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ left: 0, right: 6, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          minTickGap={compact ? 28 : 16}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          width={54}
          tickFormatter={(v: number) => compactMetric(v, format).replace("PKR ", "")}
          hide={compact}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(v: number, name: string) => [formatMetric(v, format), name]}
        />
        {keys.map((k, i) => (
          <Bar
            key={k.key}
            dataKey={k.key}
            name={k.label}
            stackId="s"
            fill={k.color}
            maxBarSize={24}
            radius={i === keys.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
          />
        ))}
        {showPrevious ? (
          <Line
            type="monotone"
            dataKey="previous"
            name="Previous period (total)"
            stroke={PREVIOUS_COLOR}
            strokeOpacity={0.7}
            strokeWidth={1.5}
            strokeDasharray="5 4"
            dot={false}
          />
        ) : null}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

function Delta({
  current,
  previous,
  invert = false,
}: {
  current: number;
  previous: number | null;
  invert?: boolean;
}) {
  if (previous === null) return null;
  if (previous === 0)
    return current === 0 ? null : <span className="text-[11px] font-medium text-success">New</span>;
  const c = ((current - previous) / Math.abs(previous)) * 100;
  const good = invert ? c <= 0 : c >= 0;
  return (
    <span
      className={cn("tabular text-[11px] font-medium", good ? "text-success" : "text-destructive")}
    >
      {c > 0 ? "+" : ""}
      {c.toFixed(0)}%
    </span>
  );
}

/** Ranked list: current value as a bar, the comparison value as a thin grey bar beneath. */
export function CompareBars({
  items,
  format,
  showPrevious,
  empty = "No data for these filters.",
}: {
  items: CompareItem[];
  format: MetricFormat;
  showPrevious: boolean;
  empty?: string;
}) {
  const max = Math.max(
    1,
    ...items.map((i) => Math.max(i.current, showPrevious ? (i.previous ?? 0) : 0)),
  );
  if (!items.length)
    return <p className="py-8 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="space-y-3.5">
      {items.map((i) => (
        <li key={i.label}>
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="min-w-0 truncate" title={i.label}>
              {i.label}
            </span>
            <span className="flex shrink-0 items-center gap-2">
              {showPrevious ? <Delta current={i.current} previous={i.previous} /> : null}
              <span className="tabular font-semibold">{formatMetric(i.current, format)}</span>
            </span>
          </div>
          <div className="mt-1.5 space-y-1">
            <div className="h-1.5 rounded-full bg-muted">
              <div
                className="h-full rounded-full"
                style={{ width: `${(i.current / max) * 100}%`, background: CURRENT_COLOR }}
              />
            </div>
            {showPrevious && i.previous !== null ? (
              <div
                className="h-1 rounded-full"
                style={{
                  width: `${(i.previous / max) * 100}%`,
                  background: PREVIOUS_COLOR,
                  opacity: 0.35,
                }}
                title={`Previous: ${formatMetric(i.previous, format)}`}
              />
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Conversion funnel with the step-to-step rate. */
export function Funnel({
  stages,
  showPrevious,
}: {
  stages: { stage: string; current: number; previous: number | null }[];
  showPrevious: boolean;
}) {
  const top = Math.max(1, stages[0]?.current ?? 1);
  return (
    <ol className="space-y-3">
      {stages.map((s, i) => {
        const prevStage = stages[i - 1];
        const rate = prevStage && prevStage.current ? (s.current / prevStage.current) * 100 : null;
        return (
          <li key={s.stage}>
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="font-medium">{s.stage}</span>
              <span className="flex items-center gap-2">
                {showPrevious ? <Delta current={s.current} previous={s.previous} /> : null}
                <span className="tabular font-semibold">{s.current.toLocaleString("en-US")}</span>
              </span>
            </div>
            <div className="mt-1.5 h-7 rounded-md bg-muted/60">
              <div
                className="flex h-full items-center rounded-md px-2 text-[11px] font-medium text-primary-foreground"
                style={{
                  width: `${Math.max(4, (s.current / top) * 100)}%`,
                  background: CURRENT_COLOR,
                  opacity: 1 - i * 0.16,
                }}
              >
                {rate !== null && (s.current / top) * 100 > 18
                  ? `${rate.toFixed(rate < 10 ? 1 : 0)}% of ${prevStage!.stage.toLowerCase()}`
                  : ""}
              </div>
            </div>
            {rate !== null && (s.current / top) * 100 <= 18 ? (
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {rate.toFixed(rate < 10 ? 1 : 0)}% of {prevStage!.stage.toLowerCase()}
              </p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/** Revenue against target, with the target shown as a marker. */
export function TargetBars({
  rows,
}: {
  rows: { id: string; name: string; revenue: number; target: number; attainment: number }[];
}) {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.revenue, r.target)));
  if (!rows.length)
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        No sales agents for these filters.
      </p>
    );
  return (
    <ul className="space-y-3.5">
      {rows.map((r) => (
        <li key={r.id}>
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">{r.name}</span>
            <span className="tabular shrink-0">
              <span className="font-semibold">{compactMetric(r.revenue, "currency")}</span>
              <span
                className={cn(
                  "ml-2 text-xs font-medium",
                  r.attainment >= 100
                    ? "text-success"
                    : r.attainment >= 70
                      ? "text-warning-foreground"
                      : "text-muted-foreground",
                )}
              >
                {r.attainment.toFixed(0)}%
              </span>
            </span>
          </div>
          <div className="relative mt-1.5 h-2 rounded-full bg-muted">
            <div
              className="h-full rounded-full"
              style={{
                width: `${(r.revenue / max) * 100}%`,
                background: r.attainment >= 100 ? "var(--color-success)" : CURRENT_COLOR,
              }}
            />
            <span
              aria-hidden="true"
              className="absolute -top-1 h-4 w-0.5 rounded bg-foreground/60"
              style={{ left: `calc(${(r.target / max) * 100}% - 1px)` }}
              title={`Target ${formatMetric(r.target, "currency")}`}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
