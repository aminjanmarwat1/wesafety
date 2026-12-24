import type { ReactNode } from "react";
import {
  BookOpen,
  ClipboardList,
  GraduationCap,
  Megaphone,
  RefreshCw,
  ShoppingCart,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { DataCard } from "@/components/common/StatCard";
import { EmptyState, ErrorState } from "@/components/common/states";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminDashboard } from "@/hooks/useAnalytics";
import { formatCurrency, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { TrendPoint } from "@/api/analytics";
import type { DashboardRange } from "@/services/adminDashboardApi";
import { AdminKpiCard } from "./AdminKpiCard";
import {
  AffiliateConversionChart,
  EnrollmentTrendChart,
  RegistrationTrendChart,
  SalesOverviewChart,
} from "./AdminCharts";
import { DashboardRangeFilter } from "./DashboardRangeFilter";
import { DashboardTabs } from "./DashboardTabs";
import {
  PendingTasksCard,
  RecentEnrollmentsCard,
  RecentOrdersCard,
  StudentActivityCard,
  TodaySummaryCard,
  TopAffiliatesCard,
  TopCoursesCard,
  type SectionState,
} from "./DashboardSections";

type TrendKey = keyof Omit<TrendPoint, "label">;

const total = (points: TrendPoint[], key: TrendKey) =>
  points.reduce((sum, point) => sum + point[key], 0);

function ChartCard({
  title,
  summary,
  state,
  isEmpty,
  emptyTitle,
  children,
}: {
  title: string;
  summary: string | undefined;
  state: SectionState;
  isEmpty: boolean;
  emptyTitle: string;
  children: ReactNode;
}) {
  return (
    <DataCard title={title} description={state.loading || state.error ? undefined : summary}>
      {state.loading ? (
        <Skeleton className="h-[250px] w-full rounded-lg" />
      ) : state.error ? (
        <ErrorState onRetry={state.onRetry} />
      ) : isEmpty ? (
        <EmptyState
          className="h-[250px] py-0"
          title={emptyTitle}
          description="Try a wider date range."
        />
      ) : (
        children
      )}
    </DataCard>
  );
}

export function AdminDashboardPage({
  range,
  onRangeChange,
}: {
  range: DashboardRange;
  onRangeChange: (range: DashboardRange) => void;
}) {
  const dashboard = useAdminDashboard(range);

  const data = dashboard.data;
  const state: SectionState = {
    loading: dashboard.loading,
    error: dashboard.error,
    onRetry: dashboard.refetch,
  };
  const trend = data?.trend ?? [];
  const period = data?.rangeLabel.toLowerCase() ?? "";

  const kpis = data?.kpis;
  const kpiLoading = dashboard.loading;
  const kpiValue = (value: number | undefined) => formatNumber(value ?? 0);

  return (
    <PageContainer>
      <DashboardTabs />
      <PageHeader
        title="Dashboard"
        description="Monitor your daily course operations and customer activity."
        actions={
          <>
            <DashboardRangeFilter value={range} onChange={onRangeChange} />
            <Button
              variant="outline"
              size="icon"
              className="size-9"
              onClick={dashboard.refetch}
              disabled={dashboard.loading || dashboard.refreshing}
              aria-label="Refresh dashboard"
            >
              <RefreshCw className={cn("size-4", dashboard.refreshing && "animate-spin")} />
            </Button>
          </>
        }
      />

      {dashboard.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load your dashboard"
            description="Check your connection and try again. Your data is safe."
            onRetry={dashboard.refetch}
          />
        </div>
      ) : (
        <div className={cn("space-y-6 transition-opacity", dashboard.refreshing && "opacity-60")}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <AdminKpiCard
              label="Total Students"
              value={kpiValue(kpis?.totalStudents.value)}
              change={kpis?.totalStudents.change}
              hint={kpis?.totalStudents.hint ?? ""}
              icon={<Users className="size-4" />}
              loading={kpiLoading}
            />
            <AdminKpiCard
              label="Active Students"
              value={kpiValue(kpis?.activeStudents.value)}
              change={kpis?.activeStudents.change}
              hint={kpis?.activeStudents.hint ?? ""}
              icon={<UserCheck className="size-4" />}
              loading={kpiLoading}
            />
            <AdminKpiCard
              label="New Students"
              value={kpiValue(kpis?.newStudents.value)}
              change={kpis?.newStudents.change}
              hint={kpis?.newStudents.hint ?? ""}
              icon={<UserPlus className="size-4" />}
              loading={kpiLoading}
            />
            <AdminKpiCard
              label="Active Courses"
              value={kpiValue(kpis?.activeCourses.value)}
              change={kpis?.activeCourses.change}
              hint={kpis?.activeCourses.hint ?? ""}
              icon={<BookOpen className="size-4" />}
              loading={kpiLoading}
            />
            <AdminKpiCard
              label="Orders Today"
              value={kpiValue(kpis?.ordersToday.value)}
              change={kpis?.ordersToday.change}
              hint={kpis?.ordersToday.hint ?? ""}
              icon={<ShoppingCart className="size-4" />}
              loading={kpiLoading}
            />
            <AdminKpiCard
              label="Pending Enrollments"
              value={kpiValue(kpis?.pendingEnrollments.value)}
              change={kpis?.pendingEnrollments.change}
              hint={kpis?.pendingEnrollments.hint ?? ""}
              icon={<GraduationCap className="size-4" />}
              invertTrend
              loading={kpiLoading}
            />
            <AdminKpiCard
              label="Affiliate Conversions"
              value={kpiValue(kpis?.affiliateConversions.value)}
              change={kpis?.affiliateConversions.change}
              hint={kpis?.affiliateConversions.hint ?? ""}
              icon={<Megaphone className="size-4" />}
              loading={kpiLoading}
            />
            <AdminKpiCard
              label="Pending Tasks"
              value={kpiValue(kpis?.pendingTasks.value)}
              hint={kpis?.pendingTasks.hint ?? ""}
              icon={<ClipboardList className="size-4" />}
              loading={kpiLoading}
            />
          </div>

          <TodaySummaryCard summary={data?.today} state={state} />

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard
              title="Student Registration Trend"
              summary={`${formatNumber(total(trend, "registrations"))} new students · ${period}`}
              state={state}
              isEmpty={total(trend, "registrations") === 0}
              emptyTitle="No registrations in this period"
            >
              <RegistrationTrendChart data={trend} />
            </ChartCard>
            <ChartCard
              title="Course Enrollment Trend"
              summary={`${formatNumber(total(trend, "enrollments"))} enrollments · ${formatNumber(total(trend, "completions"))} completions`}
              state={state}
              isEmpty={total(trend, "enrollments") === 0}
              emptyTitle="No enrollments in this period"
            >
              <EnrollmentTrendChart data={trend} />
            </ChartCard>
            <ChartCard
              title="Sales Overview"
              summary={`${formatCurrency(total(trend, "revenue"), { compact: true })} from ${formatNumber(total(trend, "orders"))} orders · ${period}`}
              state={state}
              isEmpty={total(trend, "orders") === 0}
              emptyTitle="No sales in this period"
            >
              <SalesOverviewChart data={trend} />
            </ChartCard>
            <ChartCard
              title="Affiliate Conversion Overview"
              summary={(() => {
                const signups = total(trend, "signups");
                const conversions = total(trend, "conversions");
                const rate = signups > 0 ? ((conversions / signups) * 100).toFixed(1) : "0";
                return `${formatNumber(conversions)} of ${formatNumber(signups)} referred sign-ups paid · ${rate}%`;
              })()}
              state={state}
              isEmpty={total(trend, "signups") === 0}
              emptyTitle="No affiliate referrals in this period"
            >
              <AffiliateConversionChart data={trend} />
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <RecentOrdersCard orders={data?.recentOrders ?? []} state={state} />
            <PendingTasksCard
              tasks={data?.pendingTasks ?? []}
              total={kpis?.pendingTasks.value ?? 0}
              state={state}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <RecentEnrollmentsCard enrollments={data?.recentEnrollments ?? []} state={state} />
            <StudentActivityCard activity={data?.recentActivity ?? []} state={state} />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <TopCoursesCard courses={data?.topCourses ?? []} state={state} />
            <TopAffiliatesCard affiliates={data?.topAffiliates ?? []} state={state} />
          </div>
        </div>
      )}
    </PageContainer>
  );
}
