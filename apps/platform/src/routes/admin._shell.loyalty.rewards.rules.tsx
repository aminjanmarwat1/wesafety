import { createFileRoute } from "@tanstack/react-router";
import { RewardRulesPage } from "@/components/admin/loyalty/RewardRulesPage";

export const Route = createFileRoute("/admin/_shell/loyalty/rewards/rules")({
  head: () => ({ meta: [{ title: "Reward rules — TST Partner Admin" }] }),
  component: RewardRulesPage,
});
