import { createFileRoute } from "@tanstack/react-router";
import { CommissionRulesListPage } from "@/components/admin/commissions/CommissionRulesListPage";

export const Route = createFileRoute("/admin/_shell/commissions/rules")({
  head: () => ({
    meta: [
      { title: "Commission rules — TST Partner Admin" },
      { name: "description", content: "Rates and fixed amounts for affiliate commission." },
    ],
  }),
  component: CommissionRulesListPage,
});
