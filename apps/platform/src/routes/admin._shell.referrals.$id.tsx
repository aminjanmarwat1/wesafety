import { createFileRoute } from "@tanstack/react-router";
import { ReferralDetailPage } from "@/components/admin/referrals/ReferralDetailPage";

export const Route = createFileRoute("/admin/_shell/referrals/$id")({
  head: ({ params }) => ({
    meta: [{ title: `${params.id} · Referral — TST Partner Admin` }],
  }),
  component: ReferralDetailRoute,
});

function ReferralDetailRoute() {
  const { id } = Route.useParams();
  return <ReferralDetailPage id={id} />;
}
