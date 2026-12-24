import { CalendarClock, GitCompare } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useAnalytics, useAnalyticsOptions } from "@/hooks/useAnalytics";
import { cn } from "@/lib/utils";
import type { AnalyticsFilters } from "@/api/analytics";
import { AnalyticsFilterBar } from "./AnalyticsFilterBar";
import {
  AffiliatesSection,
  AgentsSection,
  CommissionsSection,
  CoursesSection,
  OrdersSection,
  Overview,
  RevenueSection,
  StudentsSection,
} from "./AnalyticsSections";
import {
  MOODLE_PROGRESS_SECTION,
  MOODLE_SECTION,
  SECTIONS,
  type AnalyticsSection,
} from "./analyticsMeta";
import { MoodleAnalyticsSection } from "./MoodleAnalyticsSection";
import { MoodleProgressSection } from "./MoodleProgressSection";

export function AnalyticsPage({
  section: requested,
  filters,
  onSection,
  onChange,
  onReset,
  moodle = false,
}: {
  section: AnalyticsSection;
  filters: AnalyticsFilters;
  onSection: (s: AnalyticsSection) => void;
  onChange: (patch: Partial<AnalyticsFilters>) => void;
  onReset: () => void;
  /** Stage L3: show the separate Moodle LMS section (Super Admin portal only; its API is Super Admin only). Stage L6:
   *  and the separate Moodle Progress section (same rule). */
  moodle?: boolean;
}) {
  const options = useAnalyticsOptions();
  const q = useAnalytics(filters);
  const d = q.data;
  const showPrevious = filters.compare !== "none";
  // Stage L6: the Moodle Progress section follows the same rule (Super Admin portal only).
  const tabs = (moodle ? [...SECTIONS, MOODLE_SECTION] : SECTIONS).concat(
    moodle ? [MOODLE_PROGRESS_SECTION] : [],
  );
  const section: AnalyticsSection = tabs.some((s) => s.id === requested) ? requested : "overview";
  const meta = tabs.find((s) => s.id === section)!;
  const isMoodleProgress = section === "moodle-progress";
  const isMoodle = section === "moodle" || isMoodleProgress;

  return (
    <PageContainer>
      <PageHeader
        title={section === "overview" ? "Analytics" : meta.title}
        description={
          isMoodleProgress
            ? "Learner course completion from the TST LMS (Moodle), read on demand and kept separate from TST Platform progress and KPIs."
            : isMoodle
              ? "Totals from the TST LMS (Moodle), read on demand and kept separate from TST Platform figures."
              : "How revenue, students, courses and partners are trending — compared with an earlier period."
        }
      />
      <div className="space-y-5">
        {isMoodle ? null : (
          <AnalyticsFilterBar
            filters={filters}
            options={options.data}
            onChange={onChange}
            onReset={onReset}
          />
        )}

        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div
            role="tablist"
            aria-label="Analytics sections"
            className="relative -mb-px flex gap-1 overflow-x-auto border-b border-border scrollbar-slim lg:flex-1"
          >
            {tabs.map((s) => {
              const active = section === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSection(s.id)}
                  className={cn(
                    "-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {s.label}
                </button>
              );
            })}
          </div>
          {d && !isMoodle ? (
            <div
              className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground lg:pb-2 lg:pl-4"
              aria-live="polite"
            >
              <span className="inline-flex items-center gap-1.5">
                <CalendarClock className="size-3.5" />
                <span className="font-medium text-foreground">{d.period.label}</span>
              </span>
              {d.period.previousLabel ? (
                <span className="inline-flex items-center gap-1.5">
                  <GitCompare className="size-3.5" />
                  vs {d.period.previousLabel}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        {isMoodleProgress ? (
          <MoodleProgressSection />
        ) : isMoodle ? (
          <MoodleAnalyticsSection />
        ) : q.error ? (
          <div className="rounded-xl border border-border bg-card py-10 shadow-card">
            <ErrorState
              title="We couldn't load analytics"
              description="Check your connection and try again."
              onRetry={q.refetch}
            />
          </div>
        ) : q.loading || !d ? (
          <div className="space-y-4" aria-busy="true">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[0, 1, 2, 3].map((k) => (
                <Skeleton key={k} className="h-32 rounded-xl" />
              ))}
            </div>
            <Skeleton className="h-80 rounded-xl" />
          </div>
        ) : (
          <div
            className={cn("transition-opacity", q.refreshing && "opacity-60")}
            aria-busy={q.refreshing}
          >
            {section === "overview" ? (
              <Overview data={d} showPrevious={showPrevious} onOpen={onSection} />
            ) : section === "revenue" ? (
              <RevenueSection data={d} showPrevious={showPrevious} />
            ) : section === "students" ? (
              <StudentsSection data={d} showPrevious={showPrevious} />
            ) : section === "courses" ? (
              <CoursesSection data={d} showPrevious={showPrevious} />
            ) : section === "orders" ? (
              <OrdersSection data={d} showPrevious={showPrevious} />
            ) : section === "affiliates" ? (
              <AffiliatesSection data={d} showPrevious={showPrevious} />
            ) : section === "agents" ? (
              <AgentsSection data={d} showPrevious={showPrevious} />
            ) : (
              <CommissionsSection data={d} showPrevious={showPrevious} />
            )}
          </div>
        )}
      </div>
    </PageContainer>
  );
}
