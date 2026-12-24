import { createFileRoute } from "@tanstack/react-router";
import { ReferralRewardsPage } from "@/components/admin/referrals/ReferralRewardsPage";

export const Route = createFileRoute("/admin/_shell/referrals/rewards")({
  head: () => ({
    meta: [
      { title: "Referral rewards — TST Partner Admin" },
      {
        name: "description",
        content: "Commission affiliates earned through their referrals.",
      },
    ],
  }),
  component: ReferralRewardsPage,
});
