import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AffiliatePerformancePage } from "@/components/admin/affiliates/AffiliatePerformancePage";
import { previewScenario, type RawSearch } from "@/lib/adminSearch";
import type { AffiliatePeriod as Period } from "@/api/affiliates";

interface PerformanceSearch {
  period?: Exclude<Period, "90d"> | undefined;
  mock?: "empty" | "error" | undefined;
}

const PERIODS: Exclude<Period, "90d">[] = ["30d", "12m", "all"];

export const Route = createFileRoute("/admin/_shell/affiliates/performance")({
  head: () => ({
    meta: [
      { title: "Affiliate performance — TST Partner Admin" },
      {
        name: "description",
        content: "Traffic, conversions and earnings across the affiliate programme.",
      },
    ],
  }),
  validateSearch: (search: RawSearch): PerformanceSearch => ({
    period: PERIODS.find((p) => p === search["period"]),
    mock: previewScenario(search["mock"]),
  }),
  component: PerformanceRoute,
});

function PerformanceRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onPeriodChange = useCallback(
    (period: Period) =>
      navigate({
        search: (prev) => ({ ...prev, period: period === "90d" ? undefined : period }),
        replace: true,
      }),
    [navigate],
  );
  return (
    <AffiliatePerformancePage
      period={search.period ?? "90d"}
      scenario={search.mock ?? "default"}
      onPeriodChange={onPeriodChange}
    />
  );
}
