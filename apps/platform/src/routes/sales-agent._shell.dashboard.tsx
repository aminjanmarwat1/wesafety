import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SalesDashboardPage } from "@/components/sales-agent/dashboard/SalesDashboardPage";
import type { RawSearch } from "@/lib/adminSearch";
import { ISO_DAY } from "@/lib/dateRange";
import type { SalesRange } from "@/api/sales";

type Preset = "today" | "7d" | "month" | "custom";

interface DashboardSearch {
  range?: Preset | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

const PRESETS: Preset[] = ["today", "7d", "month"];

export const Route = createFileRoute("/sales-agent/_shell/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — TST Sales Agent Portal" },
      {
        name: "description",
        content: "Track your sales activity, customers and commission performance.",
      },
    ],
  }),
  // The date range lives in the URL so a view can be bookmarked or shared.
  validateSearch: (search: RawSearch): DashboardSearch => {
    const raw = search["range"];
    const day = (v: unknown) => (typeof v === "string" && ISO_DAY.test(v) ? v : undefined);
    const from = day(search["from"]);
    const to = day(search["to"]);
    if (raw === "custom") return from && to && from <= to ? { range: "custom", from, to } : {};
    return { range: PRESETS.find((p) => p === raw) };
  },
  component: SalesDashboardRoute,
});

function SalesDashboardRoute() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const range: SalesRange = { preset: s.range ?? "30d", from: s.from, to: s.to };
  const onRangeChange = useCallback(
    (next: SalesRange) =>
      void navigate({
        search: {
          range: next.preset === "30d" ? undefined : (next.preset as Preset),
          from: next.preset === "custom" ? next.from : undefined,
          to: next.preset === "custom" ? next.to : undefined,
        },
        replace: true,
      }),
    [navigate],
  );
  return <SalesDashboardPage range={range} onRangeChange={onRangeChange} />;
}
