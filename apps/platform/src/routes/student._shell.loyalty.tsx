import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { LOYALTY_VIEWS, type LoyaltyView } from "@/components/student/loyalty/loyaltyMeta";
import { LoyaltyPage } from "@/components/student/loyalty/LoyaltyPage";
import type { RawSearch } from "@/lib/adminSearch";
import { ACTIVITY_TYPES as POINTS_TYPES, type ActivityType as PointsType } from "@/api/loyalty";

interface LoyaltySearch {
  /** Page tab: Overview (default), Rewards or Points Activity. */
  view?: Exclude<LoyaltyView, "overview"> | undefined;
  /** Points Activity filter. */
  type?: PointsType | undefined;
}

export const Route = createFileRoute("/student/_shell/loyalty")({
  head: () => ({
    meta: [
      { title: "Loyalty & Rewards — TST Learner Portal" },
      {
        name: "description",
        content: "Earn points through your learning activity and redeem rewards.",
      },
    ],
  }),
  validateSearch: (search: RawSearch): LoyaltySearch => ({
    view: LOYALTY_VIEWS.find(
      (v): v is Exclude<LoyaltyView, "overview"> => v !== "overview" && v === search["view"],
    ),
    type: POINTS_TYPES.find((t) => t === search["type"]),
  }),
  component: LoyaltyRoute,
});

function LoyaltyRoute() {
  const { type, view } = Route.useSearch();
  const navigate = Route.useNavigate();
  const onType = useCallback(
    (t: PointsType | "all") =>
      void navigate({
        search: (prev) => ({ ...prev, type: t === "all" ? undefined : t }),
        replace: true,
      }),
    [navigate],
  );
  const onView = useCallback(
    (v: LoyaltyView) =>
      void navigate({
        search: (prev) => ({ type: prev.type, view: v === "overview" ? undefined : v }),
        replace: true,
      }),
    [navigate],
  );
  return (
    <LoyaltyPage type={type ?? "all"} onType={onType} view={view ?? "overview"} onView={onView} />
  );
}
