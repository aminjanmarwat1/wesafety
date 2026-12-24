import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SalesPerformancePage } from "@/components/admin/sales-agents/SalesPerformancePage";
import { previewScenario, type RawSearch } from "@/lib/adminSearch";
import { AGENT_PERIODS, type AgentPeriod } from "@/api/salesAgents";

interface PerformanceSearch {
  period?: Exclude<AgentPeriod, "90d"> | undefined;
  mock?: "empty" | "error" | undefined;
}

export const Route = createFileRoute("/admin/_shell/sales-agents/performance")({
  head: () => ({
    meta: [
      { title: "Sales performance — TST Partner Admin" },
      { name: "description", content: "How the sales team is tracking against its targets." },
    ],
  }),
  validateSearch: (search: RawSearch): PerformanceSearch => ({
    period: AGENT_PERIODS.map((p) => p.id).find(
      (p): p is Exclude<AgentPeriod, "90d"> => p !== "90d" && p === search["period"],
    ),
    mock: previewScenario(search["mock"]),
  }),
  component: PerformanceRoute,
});

function PerformanceRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onPeriodChange = useCallback(
    (period: AgentPeriod) =>
      navigate({
        search: (prev) => ({ ...prev, period: period === "90d" ? undefined : period }),
        replace: true,
      }),
    [navigate],
  );
  return <SalesPerformancePage period={search.period ?? "90d"} onPeriodChange={onPeriodChange} />;
}
