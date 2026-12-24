import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { TransactionsPage } from "@/components/admin/transactions/TransactionsPage";
import {
  parseTransactionsSearch,
  patchTransactionsSearch,
  resetTransactionsSearch,
  transactionsState,
} from "@/components/admin/transactions/transactionSearch";
import type { LedgerListQuery } from "@/api/transactions";

export const Route = createFileRoute("/admin/_shell/transactions/")({
  head: () => ({
    meta: [
      { title: "Transactions — TST Partner Admin" },
      {
        name: "description",
        content: "Ledger of course payments, commissions, payouts, wallet adjustments and refunds.",
      },
    ],
  }),
  // Filters and the open transaction live in the URL so views can be linked and shared.
  validateSearch: parseTransactionsSearch,
  component: TransactionsRoute,
});

function TransactionsRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const handleChange = useCallback(
    (patch: Partial<LedgerListQuery>) =>
      void navigate({ search: (prev) => patchTransactionsSearch(prev, patch), replace: true }),
    [navigate],
  );
  const handleReset = useCallback(
    () => void navigate({ search: resetTransactionsSearch, replace: true }),
    [navigate],
  );
  const handleSelect = useCallback(
    (id: string | null) =>
      void navigate({ search: (prev) => ({ ...prev, txn: id ?? undefined }), replace: true }),
    [navigate],
  );
  return (
    <TransactionsPage
      state={transactionsState(search)}
      selectedId={search.txn ?? null}
      onChange={handleChange}
      onReset={handleReset}
      onSelect={handleSelect}
    />
  );
}
