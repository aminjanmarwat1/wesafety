import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { LeadStage, MonthPoint, SalesAgentStatus } from "@/api/salesAgents";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { AGENT_STATUS_META, STAGE_META, attainmentTone, formatPct } from "./agentMeta";

export { StudentAvatar as AgentAvatar } from "../students/StudentBits";

export function AgentStatusBadge({ status }: { status: SalesAgentStatus }) {
  return (
    <ToneBadge tone={AGENT_STATUS_META[status].tone} label={AGENT_STATUS_META[status].label} />
  );
}

export function StageBadge({ stage }: { stage: LeadStage }) {
  return <ToneBadge tone={STAGE_META[stage].tone} label={STAGE_META[stage].label} />;
}

/** Target attainment bar (capped at 100% wide, the number shows the real value). */
export function AttainmentBar({
  value,
  label,
  size = "sm",
}: {
  value: number;
  label: string;
  size?: "sm" | "lg";
}) {
  return (
    <div className="flex items-center gap-2">
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={Math.round(value)}
        aria-valuemin={0}
        aria-valuemax={100}
        className={cn(
          "flex-1 overflow-hidden rounded-full bg-muted",
          size === "lg" ? "h-3" : "h-1.5",
        )}
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-500",
            attainmentTone(value),
          )}
          style={{ width: `${Math.min(100, Math.max(value > 0 ? 2 : 0, value))}%` }}
        />
      </div>
      <span
        className={cn(
          "tabular shrink-0 text-right font-medium",
          size === "lg" ? "w-12 text-sm" : "w-10 text-xs",
          value >= 100 ? "text-success" : "text-muted-foreground",
        )}
      >
        {formatPct(value)}
      </span>
    </div>
  );
}

const axisStyle = { fontSize: 12, fill: "var(--color-muted-foreground)" };
const tooltipStyle = {
  borderRadius: 10,
  border: "1px solid var(--color-border)",
  background: "var(--color-card)",
  color: "var(--color-card-foreground)",
  fontSize: 12,
  boxShadow: "var(--shadow-menu)",
};
const compact = (value: number) =>
  new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);

/** Monthly revenue bars against the target line. */
export function TargetChart({ data, height = 260 }: { data: MonthPoint[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ left: 0, right: 4, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisStyle} minTickGap={12} />
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={axisStyle}
          width={44}
          tickFormatter={compact}
        />
        <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => formatCurrency(value)} />
        <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} iconType="circle" iconSize={8} />
        <Bar
          dataKey="revenue"
          name="Revenue"
          fill="var(--color-chart-1)"
          radius={[4, 4, 0, 0]}
          maxBarSize={28}
        />
        <Line
          type="stepAfter"
          dataKey="target"
          name="Target"
          stroke="var(--color-chart-4)"
          strokeWidth={2}
          strokeDasharray="5 4"
          dot={false}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
