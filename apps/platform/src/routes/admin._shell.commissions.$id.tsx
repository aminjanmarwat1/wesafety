import { createFileRoute } from "@tanstack/react-router";
import { CommissionDetailPage } from "@/components/admin/commissions/CommissionDetailPage";

export const Route = createFileRoute("/admin/_shell/commissions/$id")({
  head: ({ params }) => ({ meta: [{ title: `${params.id} · Commission — TST Partner Admin` }] }),
  component: CommissionDetailRoute,
});

function CommissionDetailRoute() {
  const { id } = Route.useParams();
  return <CommissionDetailPage id={id} />;
}
