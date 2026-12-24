import { createFileRoute } from "@tanstack/react-router";
import { EarningRulesPage } from "@/components/admin/loyalty/EarningRulesPage";

export const Route = createFileRoute("/admin/_shell/loyalty/points/rules")({
  head: () => ({ meta: [{ title: "Earning rules — TST Partner Admin" }] }),
  component: EarningRulesPage,
});
