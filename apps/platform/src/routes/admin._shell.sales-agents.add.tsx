import { createFileRoute } from "@tanstack/react-router";
import { AddSalesAgentPage } from "@/components/admin/sales-agents/AddSalesAgentPage";

export const Route = createFileRoute("/admin/_shell/sales-agents/add")({
  head: () => ({
    meta: [
      { title: "Add sales agent — TST Partner Admin" },
      {
        name: "description",
        content: "Create a sales team member with a target and commission rate.",
      },
    ],
  }),
  component: AddSalesAgentPage,
});
