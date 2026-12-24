import { ArrowRight, FileSpreadsheet, FileText, FileType2, History } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { DataCard } from "@/components/common/StatCard";
import { ErrorState } from "@/components/common/states";
import { useRecentExports, useReportsOverview } from "@/hooks/useReports";
import { formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ReportFilters, ReportType } from "@/api/reports";
import { ReportIcon, Sparkline } from "./ReportBits";
import { REPORT_META, formatValue } from "./reportMeta";

const FORMAT_ICON = { csv: FileText, xlsx: FileSpreadsheet, pdf: FileType2 } as const;

/** The reports centre: one card per report with its headline numbers. */
export function ReportsOverview({
  filters,
  onOpen,
}: {
  filters: ReportFilters;
  onOpen: (type: ReportType) => void;
}) {
  const q = useReportsOverview(filters, true);
  const exports = useRecentExports();

  if (q.error)
    return (
      <div className="rounded-xl border border-border bg-card py-10 shadow-card">
        <ErrorState
          title="We couldn't load reports"
          description="Check your connection and try again."
          onRetry={q.refetch}
        />
      </div>
    );

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {q.loading || !q.data
          ? [0, 1, 2, 3, 4].map((k) => <Skeleton key={k} className="h-56 rounded-xl" />)
          : q.data.map((r) => {
              const meta = REPORT_META[r.type];
              const c = r.headline.change;
              return (
                <button
                  key={r.type}
                  type="button"
                  onClick={() => onOpen(r.type)}
                  className="group flex flex-col rounded-xl border border-border bg-card p-5 text-left shadow-card outline-none transition-shadow hover:shadow-elevated focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={`Open ${meta.title}`}
                >
                  <div className="flex items-start gap-3">
                    <ReportIcon type={r.type} size="lg" />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{meta.title}</p>
                      <p className="text-xs text-muted-foreground">{meta.description}</p>
                    </div>
                    <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-xs text-muted-foreground">{r.headline.label}</p>
                      <p className="tabular truncate text-lg font-semibold">
                        {formatValue(r.headline.value, r.headline.format)}
                      </p>
                      {c !== null ? (
                        <p
                          className={cn(
                            "text-xs font-medium",
                            c >= 0 ? "text-success" : "text-destructive",
                          )}
                        >
                          {formatPercent(c)} vs previous
                        </p>
                      ) : null}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs text-muted-foreground">{r.secondary.label}</p>
                      <p className="tabular truncate text-lg font-semibold">
                        {formatValue(r.secondary.value, r.secondary.format)}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3" aria-hidden="true">
                    <Sparkline data={r.spark} id={r.type} />
                  </div>
                  <span className="mt-2 text-xs font-medium text-primary">Open report</span>
                </button>
              );
            })}
        <DataCard
          title="Recent exports"
          description="Latest report downloads"
          className="min-w-0"
          padded={false}
        >
          {exports.error ? (
            <ErrorState title="We couldn't load recent exports" onRetry={exports.refetch} />
          ) : exports.loading ? (
            <Skeleton className="m-5 h-24" />
          ) : exports.data && exports.data.length > 0 ? (
            <ul className="divide-y divide-border">
              {exports.data.map((e) => {
                const Icon = FORMAT_ICON[e.format];
                return (
                  <li key={e.id} className="flex items-center gap-3 px-5 py-2.5">
                    <Icon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-xs">{e.filename}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {e.rows} rows · {e.by} ·{" "}
                        {new Date(e.at).toLocaleString("en-GB", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="flex flex-col items-center gap-2 px-5 py-8 text-center">
              <History className="size-5 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">Exports you make appear here.</p>
            </div>
          )}
        </DataCard>
      </div>
    </div>
  );
}
