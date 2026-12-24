import { useId } from "react";
import { Check, Loader2 } from "lucide-react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/common/states";
import { formatCurrency, formatNumber, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { FollowUp, SalesDashboard, SalesLead, SalesOrder, SalesPoint } from "@/api/sales";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import {
  COMMISSION_STATUS,
  FOLLOW_UP_STATUS,
  LEAD_STATUS,
  PRIORITY,
  timeOnly,
  when,
} from "./salesMeta";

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

// ---------------------------------------------------------------------------
// Sales performance
// ---------------------------------------------------------------------------

/** Revenue as a soft blue area; orders and conversions as thin lines on their own axis. */
export function SalesPerformanceChart({ data }: { data: SalesPoint[] }) {
  const id = useId().replace(/:/g, "");
  return (
    <ResponsiveContainer width="100%" height={280}>
      <ComposedChart data={data} margin={{ left: 0, right: 0, top: 8, bottom: 0 }}>
        <defs>
          <linearGradient id={`sales-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.18} />
            <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axis} minTickGap={20} />
        <YAxis
          yAxisId="revenue"
          tickLine={false}
          axisLine={false}
          tick={axis}
          width={44}
          tickFormatter={compact}
        />
        <YAxis
          yAxisId="count"
          orientation="right"
          tickLine={false}
          axisLine={false}
          tick={axis}
          width={28}
          allowDecimals={false}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          cursor={{ stroke: "var(--color-border)" }}
          formatter={(v: number, name: string) => [
            name === "Sales revenue" ? formatCurrency(v) : formatNumber(v),
            name,
          ]}
        />
        <Area
          yAxisId="revenue"
          type="monotone"
          dataKey="revenue"
          name="Sales revenue"
          stroke="var(--color-chart-1)"
          fill={`url(#sales-${id})`}
          activeDot={{ r: 4 }}
        />
        <Line
          yAxisId="count"
          type="monotone"
          dataKey="orders"
          name="Orders"
          stroke="var(--color-chart-4)"
          dot={false}
          activeDot={{ r: 3 }}
        />
        <Line
          yAxisId="count"
          type="monotone"
          dataKey="conversions"
          name="Conversions"
          stroke="var(--color-chart-3)"
          strokeDasharray="4 3"
          dot={false}
          activeDot={{ r: 3 }}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

// ---------------------------------------------------------------------------
// Lead funnel
// ---------------------------------------------------------------------------

export function LeadFunnel({ funnel }: { funnel: SalesDashboard["funnel"] }) {
  const stages = [
    { label: "Leads", value: funnel.leads, shade: "bg-primary" },
    { label: "Qualified", value: funnel.qualified, shade: "bg-primary/80" },
    { label: "Interested", value: funnel.interested, shade: "bg-primary/60" },
    { label: "Converted", value: funnel.converted, shade: "bg-primary/45" },
  ];
  const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "—");
  return (
    <div className="space-y-4">
      <ol className="space-y-3.5">
        {stages.map((s, i) => {
          const prev = stages[i - 1];
          return (
            <li key={s.label}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="font-medium text-foreground">{s.label}</span>
                <span className="tabular flex items-baseline gap-2">
                  {prev ? (
                    <span className="text-[11px] text-muted-foreground">
                      {pct(s.value, prev.value)} of {prev.label.toLowerCase()}
                    </span>
                  ) : null}
                  <span className="font-semibold">{formatNumber(s.value)}</span>
                </span>
              </div>
              <div className="mt-1.5 h-2 rounded-full bg-muted" aria-hidden="true">
                <div
                  className={cn("h-full rounded-full transition-[width] duration-300", s.shade)}
                  style={{
                    width: `${funnel.leads ? Math.max(2, (s.value / funnel.leads) * 100) : 0}%`,
                  }}
                />
              </div>
            </li>
          );
        })}
      </ol>
      <p className="flex items-baseline justify-between border-t border-border pt-3 text-xs text-muted-foreground">
        Lead-to-customer rate
        <span className="tabular text-sm font-semibold text-foreground">
          {pct(funnel.converted, funnel.leads)}
        </span>
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Target
// ---------------------------------------------------------------------------

export function TargetCard({ target, range }: { target: SalesDashboard["target"]; range: string }) {
  const done = target.pct >= 100;
  return (
    <section
      aria-labelledby="target-title"
      className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-6"
    >
      <p
        id="target-title"
        className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground"
      >
        {target.label}
      </p>
      <p className="tabular mt-1 text-xl font-semibold tracking-[-0.01em]">
        {formatCurrency(target.target)}
      </p>
      <p className="text-xs text-muted-foreground">{range}</p>

      <div className="mt-6 flex items-end justify-between gap-3">
        <p className="tabular text-[2.5rem] font-semibold leading-none tracking-[-0.03em] text-primary">
          {target.pct}%
        </p>
        <p className={cn("text-xs font-medium", done ? "text-success" : "text-muted-foreground")}>
          {done ? "Target reached" : "achieved"}
        </p>
      </div>
      <div
        className="mt-3 h-2 overflow-hidden rounded-full bg-primary-light"
        role="progressbar"
        aria-label="Target achievement"
        aria-valuenow={target.pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-300",
            done ? "bg-success" : "bg-primary",
          )}
          style={{ width: `${Math.min(100, target.pct)}%` }}
        />
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-border pt-4 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">Achieved</dt>
          <dd className="tabular mt-0.5 font-semibold">{formatCurrency(target.achieved)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Remaining</dt>
          <dd className="tabular mt-0.5 font-semibold">{formatCurrency(target.remaining)}</dd>
        </div>
      </dl>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Today's follow-ups
// ---------------------------------------------------------------------------

export function FollowUpList({
  items,
  busyId,
  onDone,
}: {
  items: FollowUp[];
  busyId: string | null;
  onDone: (f: FollowUp) => void;
}) {
  if (!items.length)
    return (
      <EmptyState
        className="py-8"
        title="No follow-ups today"
        description="Calls you schedule for today will appear here."
      />
    );
  return (
    <ul className="-mx-2 divide-y divide-border/70">
      {items.map((f) => {
        const s = FOLLOW_UP_STATUS[f.status];
        const p = PRIORITY[f.priority];
        return (
          <li key={f.id} className="flex items-center gap-3 px-2 py-2.5">
            <span
              className={cn(
                "tabular w-11 shrink-0 text-xs font-medium",
                f.status === "overdue" ? "text-destructive" : "text-muted-foreground",
                f.status === "done" && "line-through opacity-60",
              )}
            >
              {timeOnly(f.at)}
            </span>
            <div className="min-w-0 flex-1">
              <p
                className={cn(
                  "truncate text-sm font-medium",
                  f.status === "done" && "text-muted-foreground",
                )}
              >
                {f.customer}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {f.course}
                <span className="mx-1.5 text-subtle-foreground">·</span>
                <span className="inline-flex items-center gap-1">
                  <span className={cn("size-1.5 rounded-full", p.dot)} aria-hidden="true" />
                  {p.label}
                </span>
              </p>
            </div>
            <ToneBadge tone={s.tone} label={s.label} />
            {f.status !== "done" ? (
              <Button
                variant="ghost"
                size="icon"
                className="size-8 shrink-0 text-muted-foreground hover:text-success"
                aria-label={`Mark follow-up with ${f.customer} as done`}
                disabled={busyId === f.id}
                onClick={() => onDone(f)}
              >
                {busyId === f.id ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Check className="size-4" />
                )}
              </Button>
            ) : (
              <span className="size-8 shrink-0" aria-hidden="true" />
            )}
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

const th =
  "whitespace-nowrap px-5 py-3 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground";
const td = "px-5 py-3.5 align-middle";

function TableSkeleton() {
  return (
    <div className="space-y-3 p-5" aria-busy="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <Skeleton key={i} className="h-9" />
      ))}
    </div>
  );
}

export function RecentLeadsTable({ rows }: { rows: SalesLead[] | undefined }) {
  if (!rows) return <TableSkeleton />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[860px] text-sm">
        <thead>
          <tr className="border-b border-border">
            <th className={th}>Customer</th>
            <th className={th}>Course</th>
            <th className={th}>Lead Status</th>
            <th className={th}>Last Contact</th>
            <th className={th}>Next Follow-up</th>
            <th className={th}>Agent Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/70">
          {rows.map((l) => {
            const s = LEAD_STATUS[l.status];
            return (
              <tr key={l.id} className="transition-colors hover:bg-surface">
                <td className={td}>
                  <div className="flex items-center gap-3">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-[11px] font-semibold text-primary">
                      {initials(l.name)}
                    </span>
                    <span className="min-w-0">
                      <span className="block whitespace-nowrap font-medium">{l.name}</span>
                      <span className="block whitespace-nowrap text-xs text-muted-foreground">
                        {l.source}
                      </span>
                    </span>
                  </div>
                </td>
                <td className={cn(td, "max-w-[220px]")}>
                  <span className="line-clamp-1 text-muted-foreground">{l.course}</span>
                </td>
                <td className={td}>
                  <ToneBadge tone={s.tone} label={s.label} />
                </td>
                <td className={cn(td, "whitespace-nowrap text-xs text-muted-foreground")}>
                  {when(l.lastContactAt)}
                </td>
                <td className={cn(td, "whitespace-nowrap text-xs")}>{when(l.nextFollowUpAt)}</td>
                <td className={cn(td, "whitespace-nowrap text-xs text-muted-foreground")}>
                  {s.next}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function RecentSalesTable({ rows }: { rows: SalesOrder[] | undefined }) {
  if (!rows) return <TableSkeleton />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[820px] text-sm">
        <thead>
          <tr className="border-b border-border">
            <th className={th}>Order</th>
            <th className={th}>Customer</th>
            <th className={th}>Course</th>
            <th className={cn(th, "text-right")}>Amount</th>
            <th className={cn(th, "text-right")}>Commission</th>
            <th className={th}>Status</th>
            <th className={cn(th, "text-right")}>Date</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/70">
          {rows.map((o) => {
            const s = COMMISSION_STATUS[o.status];
            return (
              <tr key={o.id} className="transition-colors hover:bg-surface">
                <td className={cn(td, "whitespace-nowrap font-mono text-xs")}>{o.id}</td>
                <td className={cn(td, "whitespace-nowrap font-medium")}>{o.customer}</td>
                <td className={cn(td, "max-w-[240px]")}>
                  <span className="line-clamp-1 text-muted-foreground">{o.course}</span>
                </td>
                <td className={cn(td, "tabular text-right")}>{formatCurrency(o.amount)}</td>
                <td className={cn(td, "tabular text-right font-medium text-success")}>
                  {formatCurrency(o.commission)}
                </td>
                <td className={td}>
                  <ToneBadge tone={s.tone} label={s.label} />
                </td>
                <td
                  className={cn(td, "whitespace-nowrap text-right text-xs text-muted-foreground")}
                >
                  {when(o.date)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
