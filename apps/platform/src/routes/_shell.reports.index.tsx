import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ReportsPage } from "@/components/admin/reports/ReportsPage";
import type { RawSearch } from "@/lib/adminSearch";
import { parseDateRangeSearch, type DateRangePreset } from "@/lib/dateRange";
import { REPORT_TYPES, type ReportFilters, type ReportType } from "@/api/reports";

interface ReportsSearch {
  type?: ReportType | undefined;
  date?: Exclude<DateRangePreset, "all"> | undefined;
  from?: string | undefined;
  to?: string | undefined;
  course?: string | undefined;
  affiliate?: string | undefined;
  agent?: string | undefined;
  status?: string | undefined;
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

export const Route = createFileRoute("/_shell/reports/")({
  head: () => ({
    meta: [
      { title: "Reports Directory — TST Platform" },
      {
        name: "description",
        content:
          "Executive reporting suite across sales, affiliate performance, commissions, payouts and loyalty programs.",
      },
      { property: "og:title", content: "Reports Directory — TST Platform" },
      { property: "og:description", content: "Generate and audit business intelligence reports." },
    ],
  }),
  // The report and its filters live in the URL so a view can be shared.
  validateSearch: (search: RawSearch): ReportsSearch => ({
    type: REPORT_TYPES.find((t) => t === search["type"]),
    ...parseDateRangeSearch(search),
    course: str(search["course"]),
    affiliate: str(search["affiliate"]),
    agent: str(search["agent"]),
    status: str(search["status"]),
  }),
  component: ReportsIndexPage,
});

function toFilters(s: ReportsSearch): ReportFilters {
  return {
    date: { preset: s.date ?? "all", from: s.from, to: s.to },
    courseId: s.course ?? "all",
    affiliateId: s.affiliate ?? "all",
    agentId: s.agent ?? "all",
    status: s.status ?? "all",
  };
}

/** The Super Admin reports: the same server-built reports as the Admin portal. */
function ReportsIndexPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<ReportFilters>) =>
      navigate({
        search: (prev) => {
          const f = { ...toFilters(prev), ...patch };
          const date = f.date.preset === "all" ? undefined : f.date.preset;
          return {
            type: prev.type,
            date,
            from: date === "custom" ? f.date.from : undefined,
            to: date === "custom" ? f.date.to : undefined,
            course: f.courseId === "all" ? undefined : f.courseId,
            affiliate: f.affiliateId === "all" ? undefined : f.affiliateId,
            agent: f.agentId === "all" ? undefined : f.agentId,
            status: f.status === "all" ? undefined : f.status,
          };
        },
        replace: true,
      }),
    [navigate],
  );
  const onType = useCallback(
    (type: ReportType | null) =>
      navigate({ search: (prev) => ({ ...prev, type: type ?? undefined, status: undefined }) }),
    [navigate],
  );
  const onReset = useCallback(
    () => navigate({ search: (prev) => ({ type: prev.type }), replace: true }),
    [navigate],
  );
  return (
    <ReportsPage
      type={search.type ?? null}
      filters={toFilters(search)}
      portal="sa"
      onType={onType}
      onChange={onChange}
      onReset={onReset}
    />
  );
}
