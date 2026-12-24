import { createFileRoute } from "@tanstack/react-router";
import { CampaignsPage } from "@/components/affiliate/campaigns/CampaignsPage";

export const Route = createFileRoute("/affiliate/_shell/campaigns/")({
  head: () => ({
    meta: [
      { title: "Campaigns — TST Affiliate Partner Portal" },
      {
        name: "description",
        content: "Group your referral links and review recorded performance.",
      },
    ],
  }),
  component: CampaignsPage,
});
