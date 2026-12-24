import type { ReactNode } from "react";
import { CalendarDays, Flag, Gauge, TrendingUp } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useSalesTargets } from "@/hooks/useSalesAgentPortal";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { SalesTargets, TargetMetric } from "@/api/sales";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { METRIC, TARGET_STATUS, TARGET_TABS, formatMetric } from "./targetMeta";

const axis = { fontSize: 11, fill: "var(--color-subtle-foreground)" };
const tooltipStyle = {
  borderRadius: 10,
  border: "1px solid var(--color-border)",
  background: "var(--color-card)",
  color: "var(--color-card-foreground)",
  fontSize: 12,
};
const compact = (metric: TargetMetric) => (v: number) =>
  metric === "revenue"
    ? v >= 1000
      ? formatCurrency(v, { compact: true }).replace("PKR ", "")
      : String(v)
    : metric === "conversions"
      ? `${v}%`
      : String(v);

// ---------------------------------------------------------------------------
// Current target
// ---------------------------------------------------------------------------

function PaceChart({ d, metric }: { d: SalesTargets; metric: TargetMetric }) {
  const rows = d.pace[metric];
  return (
    <ResponsiveContainer width="100%" height={170}>
      <LineChart data={rows} margin={{ left: 0, right: 4, top: 6, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axis} minTickGap={28} />
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={axis}
          width={44}
          tickFormatter={compact(metric)}
          domain={metric === "conversions" ? [0, "auto"] : [0, "dataMax"]}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          cursor={{ stroke: "var(--color-border)" }}
          formatter={(v: number, name: string) => [formatMetric(metric, v), name]}
        />
        <Line
          type="monotone"
          dataKey="plan"
          name={metric === "conversions" ? "Target" : "On-target pace"}
          stroke="var(--color-chart-4)"
          strokeDasharray="4 4"
          dot={false}
        />
        <Line
          type="monotone"
          dataKey="actual"
          name={metric === "conversions" ? "Rate so far" : "Achieved so far"}
          stroke="var(--color-chart-1)"
          dot={false}
          activeDot={{ r: 4 }}
          connectNulls={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

function CurrentTarget({ d, metric }: { d: SalesTargets; metric: TargetMetric }) {
  const c = d.current[metric];
  const m = METRIC[metric];
  const st = TARGET_STATUS[c.status];
  const done = c.status === "achieved";
  // Where a straight-line pace would put you today (not meaningful for a rate).
  const expected =
    metric === "conversions"
      ? null
      : Math.round((d.period.daysElapsed / d.period.daysInMonth) * 100);
  return (
    <section
      aria-labelledby="current-target-title"
      className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-6 lg:col-span-2"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p
            id="current-target-title"
            className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground"
          >
            {m.title}
          </p>
          <p className="tabular mt-1 text-2xl font-semibold tracking-[-0.02em]">
            {c.target > 0 ? formatMetric(metric, c.target) : "No target set"}
          </p>
          <p className="text-xs text-muted-foreground">
            {d.period.label}
            {c.target > 0 ? "" : " · TST sets your monthly targets"}
          </p>
        </div>
        {c.target > 0 ? <ToneBadge tone={st.tone} label={st.label} /> : null}
      </div>

      <div className="mt-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <p
          className={cn(
            "tabular text-[3.25rem] font-semibold leading-none tracking-[-0.04em]",
            done ? "text-success" : "text-primary",
          )}
        >
          {c.pct}%
        </p>
        <dl className="grid grid-cols-2 gap-x-8 gap-y-1 text-sm">
          <dt className="text-xs text-muted-foreground">Achieved</dt>
          <dt className="text-xs text-muted-foreground">Remaining</dt>
          <dd className="tabular font-semibold">{formatMetric(metric, c.achieved)}</dd>
          <dd className="tabular font-semibold">
            {metric === "conversions"
              ? `${c.remaining.toFixed(1)} pts`
              : formatMetric(metric, c.remaining)}
          </dd>
        </dl>
      </div>

      <div className="relative mt-4">
        <div
          className="h-2.5 overflow-hidden rounded-full bg-primary-light"
          role="progressbar"
          aria-label={`${m.short} target progress`}
          aria-valuenow={c.pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className={cn(
              "h-full rounded-full transition-[width] duration-500",
              done ? "bg-success" : "bg-primary",
            )}
            style={{ width: `${Math.min(100, c.pct)}%` }}
          />
        </div>
        {expected !== null && expected < 100 ? (
          <span
            className="absolute -top-1 h-[18px] w-0.5 rounded-full bg-foreground/40"
            style={{ left: `${expected}%` }}
            aria-hidden="true"
          />
        ) : null}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {expected !== null
          ? `Day ${d.period.daysElapsed} of ${d.period.daysInMonth} · on-target pace today is ${expected}%`
          : `Share of this month's leads who became customers · goal ${formatMetric(metric, c.target)}`}
      </p>

      <div className="mt-5 border-t border-border pt-4">
        <p className="mb-1 text-xs font-medium text-muted-foreground">
          Progress through {d.period.label}
        </p>
        <PaceChart d={d} metric={metric} />
      </div>
    </section>
  );
}

function DailyTarget({ d, metric }: { d: SalesTargets; metric: TargetMetric }) {
  const c = d.current[metric];
  const m = METRIC[metric];
  const rate = metric === "conversions";
  const left = d.period.daysRemaining;
  return (
    <section
      aria-labelledby="daily-target-title"
      className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-6"
    >
      <div className="flex items-center gap-2">
        <span className="grid size-8 place-items-center rounded-lg bg-primary-soft text-primary">
          <Flag className="size-4" />
        </span>
        <h2 id="daily-target-title" className="text-sm font-semibold">
          Daily Target
        </h2>
      </div>

      <p className="mt-6 text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
        {m.required}
      </p>
      <p className="tabular mt-1 text-[2rem] font-semibold leading-none tracking-[-0.03em]">
        {c.status === "achieved"
          ? "Target reached"
          : rate
            ? `${c.requiredDaily}`
            : formatMetric(metric, c.requiredDaily)}
      </p>
      <p className="mt-1.5 text-xs text-muted-foreground">
        {c.status === "achieved"
          ? "Anything more this month is above target."
          : rate
            ? `more of this month's leads need to buy to reach ${formatMetric(metric, c.target)}`
            : left === 1
              ? "needed today — it's the last day of the month"
              : `per day for the next ${left} days`}
      </p>

      <dl className="mt-6 divide-y divide-border/70 border-t border-border text-sm">
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="flex items-center gap-2 text-muted-foreground">
            <CalendarDays className="size-4" />
            Days Remaining
          </dt>
          <dd className="tabular font-semibold">
            {left} <span className="text-xs font-normal text-muted-foreground">incl. today</span>
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="flex items-center gap-2 text-muted-foreground">
            <Gauge className="size-4" />
            {m.average}
          </dt>
          <dd className="tabular font-semibold">{formatMetric(metric, c.dailyAverage)}</dd>
        </div>
        {!rate ? (
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="flex items-center gap-2 text-muted-foreground">
              <TrendingUp className="size-4" />
              Projected month end
            </dt>
            <dd className="tabular text-right font-semibold">
              {formatMetric(metric, c.projected)}
              <span className="block text-xs font-normal text-muted-foreground">
                {c.target ? Math.round((c.projected / c.target) * 100) : 0}% of target
              </span>
            </dd>
          </div>
        ) : null}
      </dl>
    </section>
  );
}

// ---------------------------------------------------------------------------
// All four at a glance
// ---------------------------------------------------------------------------

/** PKR 1.28M — two decimals, so 1,650,000 doesn't round up to 1.7M. */
const millions = (v: number) =>
  v >= 1_000_000 ? `PKR ${(v / 1_000_000).toFixed(2)}M` : formatCurrency(v);

function Ring({ pct, done }: { pct: number; done: boolean }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 64 64" className="size-16 shrink-0 -rotate-90" aria-hidden="true">
      <circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" className="stroke-primary-light" />
      <circle
        cx="32"
        cy="32"
        r={r}
        fill="none"
        strokeWidth="6"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.min(100, pct) / 100)}
        className={cn(
          "transition-[stroke-dashoffset] duration-500",
          done ? "stroke-success" : "stroke-primary",
        )}
      />
    </svg>
  );
}

function ProgressOverview({
  d,
  metric,
  onSelect,
}: {
  d: SalesTargets;
  metric: TargetMetric;
  onSelect: (m: TargetMetric) => void;
}) {
  return (
    <section aria-labelledby="progress-title">
      <h2 id="progress-title" className="mb-3 text-sm font-semibold">
        Progress
      </h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {TARGET_TABS.map(({ value }) => {
          const c = d.current[value];
          const st = TARGET_STATUS[c.status];
          const active = value === metric;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(value)}
              className={cn(
                "flex items-center gap-4 rounded-xl border bg-card p-4 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/30",
                active ? "border-primary/40 bg-primary-soft/40" : "border-border hover:bg-surface",
              )}
            >
              <span className="relative">
                <Ring pct={c.pct} done={c.status === "achieved"} />
                <span className="tabular absolute inset-0 grid place-items-center text-sm font-semibold">
                  {c.pct}%
                </span>
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium">{METRIC[value].short}</span>
                <span className="tabular block truncate text-xs text-muted-foreground">
                  {value === "revenue"
                    ? `${millions(c.achieved)} of ${millions(c.target)}`
                    : `${formatMetric(value, c.achieved)} of ${formatMetric(value, c.target)}`}
                </span>
                <span className="mt-1 block">
                  <ToneBadge tone={st.tone} label={st.label} />
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

const th =
  "whitespace-nowrap px-4 py-3 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground first:pl-5 last:pr-5";
const td = "px-4 py-3 align-middle first:pl-5 last:pr-5";

function History({ d, metric }: { d: SalesTargets; metric: TargetMetric }) {
  const rows = d.history[metric];
  const past = rows.filter((r) => !r.current);
  const hit = past.filter((r) => r.status === "achieved").length;
  return (
    <section
      aria-labelledby="history-title"
      className="min-w-0 rounded-xl border border-border bg-card"
    >
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border px-5 py-4">
        <div>
          <h2 id="history-title" className="text-sm font-semibold">
            Target History
          </h2>
          <p className="text-xs text-muted-foreground">
            {METRIC[metric].title} by month · achieved {hit} of the last {past.length}
          </p>
        </div>
      </div>
      {/* "relative" keeps sr-only text inside the scroll box on narrow screens. */}
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[680px] text-sm">
          <thead>
            <tr className="border-b border-border">
              <th className={th}>Period</th>
              <th className={cn(th, "text-right")}>Target</th>
              <th className={cn(th, "text-right")}>Achieved</th>
              <th className={th}>Achievement</th>
              <th className={th}>Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {rows.map((r) => {
              const st = TARGET_STATUS[r.status];
              return (
                <tr
                  key={r.key}
                  className={cn(
                    "transition-colors hover:bg-surface",
                    r.current && "bg-primary-soft/30",
                  )}
                >
                  <td className={cn(td, "whitespace-nowrap font-medium")}>
                    {r.period}
                    {r.current ? (
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        This month
                      </span>
                    ) : null}
                  </td>
                  <td
                    className={cn(td, "tabular whitespace-nowrap text-right text-muted-foreground")}
                  >
                    {formatMetric(metric, r.target)}
                  </td>
                  <td className={cn(td, "tabular whitespace-nowrap text-right font-medium")}>
                    {formatMetric(metric, r.achieved)}
                  </td>
                  <td className={td}>
                    <div className="flex items-center gap-3">
                      <div
                        className="h-1.5 w-28 overflow-hidden rounded-full bg-muted"
                        aria-hidden="true"
                      >
                        <div
                          className={cn(
                            "h-full rounded-full",
                            r.status === "achieved"
                              ? "bg-success"
                              : r.status === "missed"
                                ? "bg-destructive/70"
                                : "bg-primary",
                          )}
                          style={{ width: `${Math.min(100, r.pct)}%` }}
                        />
                      </div>
                      <span className="tabular w-11 text-right text-xs font-medium">{r.pct}%</span>
                    </div>
                  </td>
                  <td className={td}>
                    <ToneBadge tone={st.tone} label={st.label} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

function Loading({ children }: { children?: ReactNode }) {
  return (
    <div className="space-y-6" aria-busy="true">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Skeleton className="h-[420px] rounded-xl lg:col-span-2" />
        <Skeleton className="h-[420px] rounded-xl" />
      </div>
      <Skeleton className="h-28 rounded-xl" />
      {children}
    </div>
  );
}

export function TargetsPage({
  metric,
  onMetric,
}: {
  metric: TargetMetric;
  onMetric: (m: TargetMetric) => void;
}) {
  const q = useSalesTargets();
  const d = q.data;
  return (
    <PageContainer>
      <PageHeader title="Targets" description="Track your sales targets and progress." />
      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load your targets"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : (
        <div className="space-y-8">
          <Tabs value={metric} onValueChange={(v) => onMetric(v as TargetMetric)}>
            <TabsList aria-label="Target type">
              {TARGET_TABS.map((t) => (
                <TabsTrigger key={t.value} value={t.value}>
                  {t.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          {!d ? (
            <Loading />
          ) : (
            <>
              <div className="-mt-2 grid grid-cols-1 gap-6 lg:grid-cols-3">
                <CurrentTarget d={d} metric={metric} />
                <DailyTarget d={d} metric={metric} />
              </div>
              <ProgressOverview d={d} metric={metric} onSelect={onMetric} />
              <History d={d} metric={metric} />
            </>
          )}
        </div>
      )}
    </PageContainer>
  );
}
