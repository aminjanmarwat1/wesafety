import { createFileRoute } from "@tanstack/react-router";
import { AddAffiliatePage } from "@/components/admin/affiliates/AddAffiliatePage";

export const Route = createFileRoute("/admin/_shell/affiliates/add")({
  head: () => ({
    meta: [
      { title: "Add affiliate — TST Partner Admin" },
      {
        name: "description",
        content: "Create a partner account with a referral code and commission rate.",
      },
    ],
  }),
  component: AddAffiliatePage,
});
