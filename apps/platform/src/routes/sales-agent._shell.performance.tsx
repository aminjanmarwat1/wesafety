import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  PerformancePage,
  type PerformanceView,
} from "@/components/sales-agent/performance/PerformancePage";
import type { RawSearch } from "@/lib/adminSearch";
import { ISO_DAY } from "@/lib/dateRange";
import type { PerformancePreset, PerformanceRange } from "@/api/sales";

type Preset = Exclude<PerformancePreset, "30d">;

interface PerformanceSearch {
  /** Defaults to the last 30 days, like the dashboard. */
  range?: Preset | undefined;
  from?: string | undefined;
  to?: string | undefined;
  /** Page tab; Overview when absent. */
  view?: Exclude<PerformanceView, "overview"> | undefined;
}

const PRESETS: Preset[] = ["today", "7d", "90d", "year"];

export const Route = createFileRoute("/sales-agent/_shell/performance")({
  head: () => ({
    meta: [
      { title: "Sales Performance — TST Sales Agent Portal" },
      {
        name: "description",
        content: "Analyze your sales activity and conversion performance.",
      },
    ],
  }),
  // The date range lives in the URL so a view can be bookmarked or shared.
  validateSearch: (search: RawSearch): PerformanceSearch => {
    const raw = search["range"];
    const day = (v: unknown) => (typeof v === "string" && ISO_DAY.test(v) ? v : undefined);
    const from = day(search["from"]);
    const to = day(search["to"]);
    const view = (["courses", "sources"] as const).find((v) => v === search["view"]);
    if (raw === "custom")
      return from && to && from <= to ? { range: "custom", from, to, view } : { view };
    return { range: PRESETS.find((p) => p === raw), view };
  },
  component: PerformanceRoute,
});

function PerformanceRoute() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const range: PerformanceRange = { preset: s.range ?? "30d", from: s.from, to: s.to };
  const onRangeChange = useCallback(
    (next: PerformanceRange) =>
      void navigate({
        search: (prev) => ({
          view: prev.view,
          range: next.preset === "30d" ? undefined : next.preset,
          from: next.preset === "custom" ? next.from : undefined,
          to: next.preset === "custom" ? next.to : undefined,
        }),
        replace: true,
      }),
    [navigate],
  );
  const onViewChange = useCallback(
    (view: PerformanceView) =>
      void navigate({
        search: (prev) => ({ ...prev, view: view === "overview" ? undefined : view }),
        replace: true,
      }),
    [navigate],
  );
  return (
    <PerformancePage
      range={range}
      view={s.view ?? "overview"}
      onRangeChange={onRangeChange}
      onViewChange={onViewChange}
    />
  );
}
