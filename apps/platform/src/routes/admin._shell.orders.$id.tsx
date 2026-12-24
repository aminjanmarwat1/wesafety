import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { OrderDetailsPage } from "@/components/admin/orders/OrderDetailsPage";
import type { RawSearch } from "@/lib/adminSearch";

export const Route = createFileRoute("/admin/_shell/orders/$id")({
  head: ({ params }) => ({ meta: [{ title: `${params.id} — Orders — TST Partner Admin` }] }),
  // ?print=true opens the print dialog once the order loads (used by the list's Print action).
  validateSearch: (search: RawSearch): { print?: boolean | undefined } => ({
    print: search["print"] === true || search["print"] === "true" ? true : undefined,
  }),
  component: OrderDetailsRoute,
});

function OrderDetailsRoute() {
  const { id } = Route.useParams();
  const { print } = Route.useSearch();
  const navigate = Route.useNavigate();
  const clearPrint = useCallback(() => navigate({ search: {}, replace: true }), [navigate]);
  return <OrderDetailsPage id={id} autoPrint={Boolean(print)} onPrinted={clearPrint} />;
}
