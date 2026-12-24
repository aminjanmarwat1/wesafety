import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { SalesAgentProfilePage } from "@/components/admin/sales-agents/SalesAgentProfilePage";
import { PROFILE_TABS, type AgentTab } from "@/components/admin/sales-agents/agentMeta";
import type { RawSearch } from "@/lib/adminSearch";

interface ProfileSearch {
  tab?: Exclude<AgentTab, "overview"> | undefined;
}

export const Route = createFileRoute("/admin/_shell/sales-agents/$id")({
  head: ({ params }) => ({ meta: [{ title: `${params.id} · Sales agent — TST Partner Admin` }] }),
  validateSearch: (search: RawSearch): ProfileSearch => ({
    tab: PROFILE_TABS.find(
      (t): t is Exclude<AgentTab, "overview"> => t !== "overview" && t === search["tab"],
    ),
  }),
  component: SalesAgentRoute,
});

function SalesAgentRoute() {
  const { id } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onTabChange = useCallback(
    (tab: AgentTab) =>
      navigate({ search: { tab: tab === "overview" ? undefined : tab }, replace: true }),
    [navigate],
  );
  return <SalesAgentProfilePage id={id} tab={search.tab ?? "overview"} onTabChange={onTabChange} />;
}
