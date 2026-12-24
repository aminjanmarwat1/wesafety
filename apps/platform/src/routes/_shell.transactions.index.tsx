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

export const Route = createFileRoute("/_shell/transactions/")({
  head: () => ({
    meta: [
      { title: "All Transactions — TST Partner Platform" },
      {
        name: "description",
        content:
          "Comprehensive ledger of student payments, commission clearances and partner withdrawals.",
      },
      { property: "og:title", content: "All Transactions — TST Partner Platform" },
      {
        property: "og:description",
        content: "Audit every credit and debit across partner wallets and platform revenue.",
      },
    ],
  }),
  validateSearch: parseTransactionsSearch,
  component: AllTransactionsPage,
});

/** The Super Admin ledger: the same server-built transactions as the Admin portal. */
function AllTransactionsPage() {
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
      portal="sa"
      state={transactionsState(search)}
      selectedId={search.txn ?? null}
      onChange={handleChange}
      onReset={handleReset}
      onSelect={handleSelect}
    />
  );
}
