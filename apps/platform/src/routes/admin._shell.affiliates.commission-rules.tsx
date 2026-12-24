import { createFileRoute } from "@tanstack/react-router";
import { CommissionRulesPage } from "@/components/admin/affiliates/CommissionRulesPage";

export const Route = createFileRoute("/admin/_shell/affiliates/commission-rules")({
  head: () => ({
    meta: [
      { title: "Commission rules — TST Partner Admin" },
      {
        name: "description",
        content: "How affiliate commission is calculated, held and paid out.",
      },
    ],
  }),
  component: CommissionRulesPage,
});
