import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { isRangePreset } from "@/components/affiliate/dashboard/affiliateMeta";
import { PerformancePage } from "@/components/affiliate/performance/PerformancePage";
import type { RawSearch } from "@/lib/adminSearch";
import { ISO_DAY } from "@/lib/dateRange";
import type { AffiliateRange, AffiliateRangePreset } from "@/lib/affiliatePortal";

interface PerformanceSearch {
  range?: Exclude<AffiliateRangePreset, "30d"> | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

export const Route = createFileRoute("/affiliate/_shell/performance")({
  head: () => ({
    meta: [
      { title: "Performance — TST Affiliate Partner Portal" },
      { name: "description", content: "Analyze your affiliate marketing performance." },
    ],
  }),
  validateSearch: (search: RawSearch): PerformanceSearch => {
    const raw = search["range"];
    const day = (v: unknown) => (typeof v === "string" && ISO_DAY.test(v) ? v : undefined);
    const from = day(search["from"]);
    const to = day(search["to"]);
    if (raw === "custom") return from && to && from <= to ? { range: "custom", from, to } : {};
    return { range: isRangePreset(raw) && raw !== "30d" && raw !== "custom" ? raw : undefined };
  },
  component: PerformanceRoute,
});

function PerformanceRoute() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const range: AffiliateRange = { preset: s.range ?? "30d", from: s.from, to: s.to };
  const onRangeChange = useCallback(
    (next: AffiliateRange) =>
      void navigate({
        search: {
          range: next.preset === "30d" ? undefined : next.preset,
          from: next.preset === "custom" ? next.from : undefined,
          to: next.preset === "custom" ? next.to : undefined,
        },
        replace: true,
      }),
    [navigate],
  );
  return <PerformancePage range={range} onRangeChange={onRangeChange} />;
}
