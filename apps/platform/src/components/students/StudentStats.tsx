import { CheckCircle2, GraduationCap, UserCheck, UserPlus } from "lucide-react";
import { StatCard } from "@/components/common/StatCard";
import type { StudentStats as Stats } from "@/api/students";

/** KPI cards from GET /api/students (stats). */
export function StudentStats({ stats }: { stats: Stats | undefined }) {
  const s = stats ?? {
    total: 0,
    active: 0,
    inactive: 0,
    suspended: 0,
    pending: 0,
    newThisMonth: 0,
    completed: 0,
  };
  const pct = s.total ? Math.round((s.active / s.total) * 100) : 0;
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard
        label="Total Students"
        value={s.total.toLocaleString()}
        changeLabel={`${s.pending.toLocaleString()} pending · ${s.suspended.toLocaleString()} suspended`}
        icon={<GraduationCap className="size-4" />}
      />
      <StatCard
        label="Active Students"
        value={s.active.toLocaleString()}
        changeLabel={`${pct}% of all students`}
        icon={<UserCheck className="size-4" />}
      />
      <StatCard
        label="New This Month"
        value={s.newThisMonth.toLocaleString()}
        changeLabel="Registered since the 1st"
        icon={<UserPlus className="size-4" />}
      />
      <StatCard
        label="Completed Students"
        value={s.completed.toLocaleString()}
        changeLabel="Completed at least one course"
        icon={<CheckCircle2 className="size-4" />}
      />
    </div>
  );
}
