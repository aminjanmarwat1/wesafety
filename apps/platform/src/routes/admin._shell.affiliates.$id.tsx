import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AffiliateProfilePage } from "@/components/admin/affiliates/AffiliateProfilePage";
import { PROFILE_TABS, type AffiliateTab } from "@/components/admin/affiliates/affiliateMeta";
import type { RawSearch } from "@/lib/adminSearch";

interface ProfileSearch {
  tab?: Exclude<AffiliateTab, "overview"> | undefined;
}

export const Route = createFileRoute("/admin/_shell/affiliates/$id")({
  head: ({ params }) => ({
    meta: [{ title: `${params.id} · Affiliate — TST Partner Admin` }],
  }),
  validateSearch: (search: RawSearch): ProfileSearch => ({
    tab: PROFILE_TABS.find(
      (t): t is Exclude<AffiliateTab, "overview"> => t !== "overview" && t === search["tab"],
    ),
  }),
  component: AffiliateProfileRoute,
});

function AffiliateProfileRoute() {
  const { id } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onTabChange = useCallback(
    (tab: AffiliateTab) =>
      navigate({ search: { tab: tab === "overview" ? undefined : tab }, replace: true }),
    [navigate],
  );
  return <AffiliateProfilePage id={id} tab={search.tab ?? "overview"} onTabChange={onTabChange} />;
}
