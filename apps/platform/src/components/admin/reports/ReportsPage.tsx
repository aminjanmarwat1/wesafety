import { CalendarClock } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useReport, useReportOptions } from "@/hooks/useReports";
import { cn } from "@/lib/utils";
import {
  REPORT_TYPES,
  UNUSED_FILTERS,
  type ReportFilters,
  type ReportOptions,
  type ReportType,
} from "@/api/reports";
import { ExportMenu } from "./ExportMenu";
import { ReportFilterBar } from "./ReportFilterBar";
import { ReportsOverview } from "./ReportsOverview";
import { ReportView } from "./ReportView";
import { ReportIcon } from "./ReportBits";
import { ReportPortal, type Portal } from "./reportPortal";
import { REPORT_META } from "./reportMeta";

/** "Course: NEBOSH · Status: Paid" — the active filters, shown above the report. */
function describeFilters(type: ReportType | null, f: ReportFilters, o: ReportOptions | undefined) {
  if (!o) return "";
  const unused = type ? UNUSED_FILTERS[type] : [];
  const parts: string[] = [];
  const label = (list: { id: string; label: string }[], id: string) =>
    list.find((x) => x.id === id)?.label ?? id;
  if (f.courseId !== "all" && !unused.includes("course"))
    parts.push(`Course: ${label(o.courses, f.courseId)}`);
  if (f.affiliateId !== "all" && !unused.includes("affiliate"))
    parts.push(`Affiliate: ${label(o.affiliates, f.affiliateId)}`);
  if (f.agentId !== "all" && !unused.includes("agent"))
    parts.push(`Sales agent: ${label(o.agents, f.agentId)}`);
  if (type && f.status !== "all") parts.push(`Status: ${label(o.statuses[type], f.status)}`);
  return parts.join(" · ");
}

export function ReportsPage({
  type,
  filters,
  portal = "admin",
  onType,
  onChange,
  onReset,
}: {
  type: ReportType | null;
  filters: ReportFilters;
  /** Where record links point (the Super Admin portal has fewer detail pages). */
  portal?: Portal;
  onType: (type: ReportType | null) => void;
  onChange: (patch: Partial<ReportFilters>) => void;
  onReset: () => void;
}) {
  const options = useReportOptions();
  const report = useReport(type, filters);
  const filterText = describeFilters(type, filters, options.data);
  const types = options.data?.types ?? REPORT_TYPES;

  return (
    <ReportPortal.Provider value={portal}>
      <PageContainer>
        <PageHeader
          title={type ? REPORT_META[type].title : "Reports"}
          description={
            type
              ? REPORT_META[type].description
              : "Sales, partner, commission, payout and loyalty reports in one place."
          }
          actions={
            type ? (
              <ExportMenu
                report={report.data}
                filters={filters}
                disabled={report.loading || report.error}
              />
            ) : undefined
          }
        />
        <div className="space-y-5">
          <ReportFilterBar
            type={type}
            filters={filters}
            options={options.data}
            onType={onType}
            onChange={onChange}
            onReset={onReset}
          />

          <div
            role="tablist"
            aria-label="Reports"
            className="relative flex gap-1 overflow-x-auto border-b border-border scrollbar-slim"
          >
            {([null, ...types] as const).map((t) => {
              const active = type === t;
              return (
                <button
                  key={t ?? "all"}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onType(t)}
                  className={cn(
                    "-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t ? REPORT_META[t].title.replace(" Report", "") : "All reports"}
                </button>
              );
            })}
          </div>

          {type === null ? (
            <ReportsOverview filters={filters} onOpen={(t) => onType(t)} />
          ) : report.error ? (
            <div className="rounded-xl border border-border bg-card py-10 shadow-card">
              <ErrorState
                title="We couldn't build this report"
                description="Check your connection and filters, then try again."
                onRetry={report.refetch}
              />
            </div>
          ) : report.loading || !report.data ? (
            <div className="space-y-4" aria-busy="true">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[0, 1, 2, 3].map((k) => (
                  <Skeleton key={k} className="h-32 rounded-xl" />
                ))}
              </div>
              <Skeleton className="h-80 rounded-xl" />
              <Skeleton className="h-96 rounded-xl" />
            </div>
          ) : (
            <div
              className={cn("space-y-4 transition-opacity", report.refreshing && "opacity-60")}
              aria-busy={report.refreshing}
            >
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface/50 px-4 py-3 text-sm">
                <ReportIcon type={report.data.type} />
                <span className="font-medium">{report.data.title}</span>
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <CalendarClock className="size-3.5" />
                  {report.data.period}
                </span>
                {report.data.previousPeriod ? (
                  <span className="text-muted-foreground">· vs {report.data.previousPeriod}</span>
                ) : null}
                {filterText ? <span className="text-muted-foreground">· {filterText}</span> : null}
                <span className="text-xs text-muted-foreground sm:ml-auto">
                  Generated{" "}
                  {new Date(report.data.generatedAt).toLocaleTimeString("en-GB", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>
              <ReportView report={report.data} filters={filters} />
            </div>
          )}
        </div>
      </PageContainer>
    </ReportPortal.Provider>
  );
}
