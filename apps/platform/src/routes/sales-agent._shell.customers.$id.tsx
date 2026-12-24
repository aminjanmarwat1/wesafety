import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { CustomerProfilePage } from "@/components/sales-agent/customers/CustomerProfilePage";
import { CUSTOMER_TABS, type CustomerTab } from "@/components/sales-agent/customers/customerMeta";
import type { RawSearch } from "@/lib/adminSearch";

interface ProfileSearch {
  tab?: Exclude<CustomerTab, "overview"> | undefined;
}

export const Route = createFileRoute("/sales-agent/_shell/customers/$id")({
  head: ({ params }) => ({
    meta: [{ title: `Customer ${params.id} — TST Sales Agent Portal` }],
  }),
  // The open tab is in the URL so a link can point straight at Orders or Follow-ups.
  validateSearch: (search: RawSearch): ProfileSearch => ({
    tab: CUSTOMER_TABS.map((t) => t.value).find(
      (t): t is Exclude<CustomerTab, "overview"> => t === search["tab"] && t !== "overview",
    ),
  }),
  component: CustomerProfileRoute,
});

function CustomerProfileRoute() {
  const { id } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const onTab = useCallback(
    (tab: CustomerTab) =>
      void navigate({
        search: { tab: tab === "overview" ? undefined : tab },
        replace: true,
      }),
    [navigate],
  );
  return <CustomerProfilePage id={id.toUpperCase()} tab={search.tab ?? "overview"} onTab={onTab} />;
}
