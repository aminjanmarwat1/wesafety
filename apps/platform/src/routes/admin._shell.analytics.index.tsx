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

export const Route = createFileRoute("/admin/_shell/analytics/")({
  head: () => ({
    meta: [
      { title: "Analytics — TST Partner Admin" },
      { name: "description", content: "Revenue, student, course and partner analytics." },
    ],
  }),
  validateSearch: parseAnalyticsSearch,
  component: AnalyticsRoute,
});

function AnalyticsRoute() {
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
    />
  );
}
