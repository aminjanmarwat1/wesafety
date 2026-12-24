import { createFileRoute } from "@tanstack/react-router";
import { PayoutDetailPage } from "@/components/admin/payouts/PayoutDetailPage";

export const Route = createFileRoute("/admin/_shell/payouts/$id")({
  head: ({ params }) => ({ meta: [{ title: `${params.id} · Payout — TST Partner Admin` }] }),
  component: PayoutRoute,
});

function PayoutRoute() {
  const { id } = Route.useParams();
  return <PayoutDetailPage id={id} />;
}
