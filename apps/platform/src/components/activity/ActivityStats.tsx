import { Activity, Calendar, ShieldCheck, Cpu } from "lucide-react";
import { StatCard } from "@/components/common/StatCard";

interface ActivityStatsProps {
  totalCount: number;
  todayCount: number;
  adminCount: number;
  systemCount: number;
  /** "Last 30 days" etc. — the period the totals cover. */
  periodLabel?: string;
  loading?: boolean;
}

/** Activity KPIs — every number comes from the server (GET /api/activity). */
export function ActivityStats({
  totalCount,
  todayCount,
  adminCount,
  systemCount,
  periodLabel = "Selected period",
  loading = false,
}: ActivityStatsProps) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard
        label="Total Activities"
        value={totalCount.toLocaleString()}
        changeLabel={periodLabel}
        icon={<Activity className="size-4" />}
        loading={loading}
      />
      <StatCard
        label="Today"
        value={todayCount.toLocaleString()}
        changeLabel="Since midnight"
        icon={<Calendar className="size-4" />}
        loading={loading}
      />
      <StatCard
        label="Admin Actions"
        value={adminCount.toLocaleString()}
        changeLabel={periodLabel}
        icon={<ShieldCheck className="size-4" />}
        loading={loading}
      />
      <StatCard
        label="System Events"
        value={systemCount.toLocaleString()}
        changeLabel="Automated, no user"
        icon={<Cpu className="size-4" />}
        loading={loading}
      />
    </div>
  );
}
