import { createFileRoute } from "@tanstack/react-router";
import { SalesCommissionPage } from "@/components/admin/sales-agents/SalesCommissionPage";
import { previewScenario, type RawSearch } from "@/lib/adminSearch";

interface CommissionSearch {
  mock?: "empty" | "error" | undefined;
}

export const Route = createFileRoute("/admin/_shell/sales-agents/commission")({
  head: () => ({
    meta: [
      { title: "Sales commission — TST Partner Admin" },
      { name: "description", content: "What each sales agent has earned and when it's paid." },
    ],
  }),
  validateSearch: (search: RawSearch): CommissionSearch => ({
    mock: previewScenario(search["mock"]),
  }),
  component: CommissionRoute,
});

function CommissionRoute() {
  return <SalesCommissionPage />;
}
