import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AnalyticsPage } from "@/components/admin/analytics/AnalyticsPage";
import {
  parseAnalyticsSearch,
  patchAnalyticsSearch,
  searchToAnalyticsFilters,
  type AnalyticsSection,
} from "@/components/admin/analytics/analyticsMeta";
import type { AnalyticsFilters } from "@/api/analytics";

export const Route = createFileRoute("/_shell/analytics/")({
  head: () => ({
    meta: [
      { title: "Analytics Overview — TST Platform" },
      {
        name: "description",
        content:
          "Holistic business intelligence across revenue velocity, customer acquisition funnels, partner yields, and curriculum performance.",
      },
      { property: "og:title", content: "Analytics Overview — TST Platform" },
      { property: "og:description", content: "Executive analytics dashboard for TST Academy." },
    ],
  }),
  validateSearch: parseAnalyticsSearch,
  component: AnalyticsIndexPage,
});

/**
 * The Super Admin analytics: the same server-computed analytics as the Admin portal, plus (Stage L3) the separate
 * Moodle LMS section.
 */
function AnalyticsIndexPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<AnalyticsFilters>) =>
      navigate({ search: (prev) => patchAnalyticsSearch(prev, patch), replace: true }),
    [navigate],
  );
  const onSection = useCallback(
    (s: AnalyticsSection) =>
      navigate({ search: (prev) => ({ ...prev, section: s === "overview" ? undefined : s }) }),
    [navigate],
  );
  const onReset = useCallback(
    () => navigate({ search: (prev) => ({ section: prev.section }), replace: true }),
    [navigate],
  );
  return (
    <AnalyticsPage
      section={search.section ?? "overview"}
      filters={searchToAnalyticsFilters(search)}
      onSection={onSection}
      onChange={onChange}
      onReset={onReset}
      moodle
    />
  );
}
