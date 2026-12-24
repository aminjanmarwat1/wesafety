import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AffiliateDashboardPage } from "@/components/affiliate/dashboard/AffiliateDashboardPage";
import { isRangePreset } from "@/components/affiliate/dashboard/affiliateMeta";
import type { RawSearch } from "@/lib/adminSearch";
import { ISO_DAY } from "@/lib/dateRange";
import type { AffiliateRange, AffiliateRangePreset } from "@/lib/affiliatePortal";

interface DashboardSearch {
  range?: Exclude<AffiliateRangePreset, "30d"> | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

export const Route = createFileRoute("/affiliate/_shell/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — TST Affiliate Partner Portal" },
      { name: "description", content: "Track your referrals, conversions and earnings." },
    ],
  }),
  // The date range lives in the URL so a view can be bookmarked or shared.
  validateSearch: (search: RawSearch): DashboardSearch => {
    const raw = search["range"];
    const from =
      typeof search["from"] === "string" && ISO_DAY.test(search["from"])
        ? search["from"]
        : undefined;
    const to =
      typeof search["to"] === "string" && ISO_DAY.test(search["to"]) ? search["to"] : undefined;
    if (raw === "custom") return from && to && from <= to ? { range: "custom", from, to } : {};
    return { range: isRangePreset(raw) && raw !== "30d" && raw !== "custom" ? raw : undefined };
  },
  component: AffiliateDashboardRoute,
});

function AffiliateDashboardRoute() {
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
  return <AffiliateDashboardPage range={range} onRangeChange={onRangeChange} />;
}
