import { createFileRoute } from "@tanstack/react-router";
import { RewardFormPage } from "@/components/admin/loyalty/RewardFormPage";

export const Route = createFileRoute("/admin/_shell/loyalty/rewards/$id")({
  head: ({ params }) => ({ meta: [{ title: `${params.id} · Reward — TST Partner Admin` }] }),
  component: RewardRoute,
});

function RewardRoute() {
  const { id } = Route.useParams();
  return <RewardFormPage key={id} id={id} />;
}
