import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { PayoutsPage } from "@/components/sales-agent/payouts/PayoutsPage";
import type { RawSearch } from "@/lib/adminSearch";

interface PayoutsSearch {
  /** Payout open in the details drawer. */
  payout?: string | undefined;
}

export const Route = createFileRoute("/sales-agent/_shell/payouts")({
  head: () => ({
    meta: [
      { title: "Payouts — TST Sales Agent Portal" },
      { name: "description", content: "Track your commission payout requests." },
    ],
  }),
  validateSearch: (search: RawSearch): PayoutsSearch => {
    const payout = search["payout"];
    return { payout: typeof payout === "string" && /^PAY-\d+$/.test(payout) ? payout : undefined };
  },
  component: PayoutsRoute,
});

function PayoutsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onSelect = useCallback(
    (id: string | null) => void navigate({ search: { payout: id ?? undefined }, replace: true }),
    [navigate],
  );
  return <PayoutsPage selectedId={search.payout ?? null} onSelect={onSelect} />;
}
