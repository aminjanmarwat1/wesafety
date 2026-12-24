import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { TargetsPage } from "@/components/sales-agent/targets/TargetsPage";
import type { RawSearch } from "@/lib/adminSearch";
import type { TargetMetric } from "@/api/sales";

type Tab = Exclude<TargetMetric, "revenue">;

interface TargetsSearch {
  /** Target type tab; Revenue when absent. */
  type?: Tab | undefined;
}

const TABS: Tab[] = ["orders", "customers", "conversions"];

export const Route = createFileRoute("/sales-agent/_shell/targets")({
  head: () => ({
    meta: [
      { title: "Targets — TST Sales Agent Portal" },
      { name: "description", content: "Track your sales targets and progress." },
    ],
  }),
  validateSearch: (search: RawSearch): TargetsSearch => ({
    type: TABS.find((t) => t === search["type"]),
  }),
  component: TargetsRoute,
});

function TargetsRoute() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const onMetric = useCallback(
    (m: TargetMetric) =>
      void navigate({ search: { type: m === "revenue" ? undefined : m }, replace: true }),
    [navigate],
  );
  return <TargetsPage metric={s.type ?? "revenue"} onMetric={onMetric} />;
}
