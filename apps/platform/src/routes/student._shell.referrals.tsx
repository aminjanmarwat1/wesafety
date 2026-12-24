import { createFileRoute } from "@tanstack/react-router";
import { ReferralsPage } from "@/components/student/referrals/ReferralsPage";

export const Route = createFileRoute("/student/_shell/referrals")({
  head: () => ({
    meta: [
      { title: "Referrals — TST Learner Portal" },
      {
        name: "description",
        content: "How you joined TST and how to become a referral partner.",
      },
    ],
  }),
  component: ReferralsPage,
});
