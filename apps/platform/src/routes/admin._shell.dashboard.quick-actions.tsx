import { createFileRoute } from "@tanstack/react-router";
import { AdminQuickActionsPage } from "@/components/admin/quick-actions/AdminQuickActionsPage";

export const Route = createFileRoute("/admin/_shell/dashboard/quick-actions")({
  head: () => ({
    meta: [
      { title: "Quick Actions — TST Partner Admin" },
      { name: "description", content: "Start everyday Admin tasks in a couple of clicks." },
    ],
  }),
  component: AdminQuickActionsPage,
});
