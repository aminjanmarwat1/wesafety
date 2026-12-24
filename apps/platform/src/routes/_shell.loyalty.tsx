import { createFileRoute, Outlet } from "@tanstack/react-router";
import { PageTabs } from "@/components/layout/PageTabs";

const LOYALTY_TABS = [
  { title: "Loyalty Points", path: "/loyalty/points" },
  { title: "Rewards", path: "/loyalty/rewards" },
  { title: "Redemptions", path: "/loyalty/redemptions" },
];

/** Loyalty is one module in the sidebar; its three pages are tabs here. */
export const Route = createFileRoute("/_shell/loyalty")({
  component: () => (
    <>
      <PageTabs label="Loyalty pages" tabs={LOYALTY_TABS} />
      <Outlet />
    </>
  ),
});
