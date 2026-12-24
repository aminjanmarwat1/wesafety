import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { ErrorState } from "@/components/common/states";
import type { AffiliatePeriod as Period } from "@/api/affiliates";
import { useAffiliatesPerformance } from "@/hooks/useAffiliates";
import { cn } from "@/lib/utils";
import type { MockScenario } from "@/services/adminDashboardApi";
import { PerformancePanel, PerformanceSkeleton } from "./AffiliatePerformance";
import { PERIODS, periodLabel } from "./affiliateMeta";

/** Segmented period switcher (30 days / 90 days / 12 months / all time). */
export function PeriodTabs({
  value,
  onChange,
  label,
}: {
  value: Period;
  onChange: (period: Period) => void;
  label: string;
}) {
  const order: Period[] = ["30d", "90d", "12m", "all"];
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex rounded-lg border border-border bg-card p-0.5 shadow-card"
    >
      {order.map((id) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          onClick={() => onChange(id)}
          className={cn(
            "rounded-md px-3 py-1.5 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
            value === id
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {PERIODS.find((p) => p.id === id)?.label.replace("Last ", "")}
        </button>
      ))}
    </div>
  );
}

/** A period → date_from / date_to (local days). */
export function periodDates(period: Period): { date_from: string; date_to: string } {
  const today = new Date();
  const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const back = (days: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() - days);
    return ymd(d);
  };
  const from = period === "30d" ? back(29) : period === "90d" ? back(89) : period === "12m" ? back(364) : "2015-01-01";
  return { date_from: from, date_to: ymd(today) };
}

export function AffiliatePerformancePage({
  period,
  scenario,
  onPeriodChange,
}: {
  period: Period;
  scenario: MockScenario;
  onPeriodChange: (period: Period) => void;
}) {
  const query = useAffiliatesPerformance(periodDates(period));
  const report = { ...query, error: query.error || scenario === "error" };
  return (
    <PageContainer>
      <PageHeader
        title="Affiliate performance"
        description="Traffic, conversions and earnings across the whole affiliate programme."
        actions={<PeriodTabs value={period} onChange={onPeriodChange} label="Period" />}
      />
      {report.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            title="We couldn't load performance"
            description="Check your connection and try again."
            onRetry={report.refetch}
          />
        </div>
      ) : report.loading || !report.data ? (
        <PerformanceSkeleton />
      ) : (
        <div
          className={cn("transition-opacity", report.refreshing && "opacity-60")}
          aria-busy={report.refreshing}
        >
          <PerformancePanel report={report.data} periodText={periodLabel(period)} leaderboard />
        </div>
      )}
    </PageContainer>
  );
}
