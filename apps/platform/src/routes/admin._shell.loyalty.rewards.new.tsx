import { createFileRoute } from "@tanstack/react-router";
import { RewardFormPage } from "@/components/admin/loyalty/RewardFormPage";

export const Route = createFileRoute("/admin/_shell/loyalty/rewards/new")({
  head: () => ({ meta: [{ title: "Create reward — TST Partner Admin" }] }),
  component: () => <RewardFormPage id={null} />,
});
