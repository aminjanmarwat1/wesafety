import { createFileRoute } from "@tanstack/react-router";
import { PointsOverviewPage } from "@/components/admin/loyalty/PointsOverviewPage";

export const Route = createFileRoute("/admin/_shell/loyalty/points/")({
  head: () => ({ meta: [{ title: "Loyalty points — TST Partner Admin" }] }),
  component: PointsOverviewPage,
});
