import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { RewardsListPage, type RewardsPageState } from "@/components/admin/loyalty/RewardsListPage";
import { previewScenario, type RawSearch } from "@/lib/adminSearch";
import { REWARD_CATEGORIES, type RewardCategory, type RewardStatus } from "@/api/loyalty";

interface RewardsSearch {
  q?: string | undefined;
  status?: RewardStatus | undefined;
  category?: RewardCategory | undefined;
  sort?: "redemptions" | "name" | undefined;
  dir?: "asc" | "desc" | undefined;
  mock?: "empty" | "error" | undefined;
}

const STATUSES: RewardStatus[] = ["active", "draft", "archived"];

export const Route = createFileRoute("/admin/_shell/loyalty/rewards/")({
  head: () => ({ meta: [{ title: "Rewards — TST Partner Admin" }] }),
  validateSearch: (search: RawSearch): RewardsSearch => {
    const q = search["q"];
    return {
      q: typeof q === "string" && q.trim() ? q : undefined,
      status: STATUSES.find((s) => s === search["status"]),
      category: REWARD_CATEGORIES.find((c) => c === search["category"]),
      sort:
        search["sort"] === "redemptions" || search["sort"] === "name" ? search["sort"] : undefined,
      dir: search["dir"] === "asc" || search["dir"] === "desc" ? search["dir"] : undefined,
      mock: previewScenario(search["mock"]),
    };
  },
  component: RewardsRoute,
});

function toState(s: RewardsSearch): RewardsPageState {
  return {
    search: s.q ?? "",
    status: s.status ?? "all",
    category: s.category ?? "all",
    sort: s.sort ?? "points",
    dir: s.dir ?? (s.sort === "name" ? "asc" : s.sort ? "desc" : "asc"),
  };
}

function RewardsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onChange = useCallback(
    (patch: Partial<RewardsPageState>) =>
      navigate({
        search: (prev) => {
          const s = { ...toState(prev), ...patch };
          const defaultDir = s.sort === "name" || s.sort === "points" ? "asc" : "desc";
          return {
            mock: prev.mock,
            q: s.search.trim() || undefined,
            status: s.status === "all" ? undefined : s.status,
            category: s.category === "all" ? undefined : s.category,
            sort: s.sort === "points" ? undefined : s.sort,
            dir: s.dir === defaultDir ? undefined : s.dir,
          };
        },
        replace: true,
      }),
    [navigate],
  );
  const onReset = useCallback(
    () => navigate({ search: (prev) => ({ mock: prev.mock, status: prev.status }), replace: true }),
    [navigate],
  );
  return <RewardsListPage state={toState(search)} onChange={onChange} onReset={onReset} />;
}
