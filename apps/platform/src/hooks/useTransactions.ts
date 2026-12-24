import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ApiError } from "@/api/client";
import { transactionsApi, type LedgerListQuery, type PartnerLedgerQuery } from "@/api/transactions";

/** Pages read transactions only through these hooks, never the API directly. */

function view<T>(result: {
  data: T | undefined;
  error: unknown;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  refetch: () => unknown;
}) {
  // Someone else's (or a mistyped) transaction is a 404 — shown as "not found", not as an outage.
  const notFound = result.error instanceof ApiError && result.error.status === 404;
  return {
    data: result.data,
    notFound,
    loading: result.isPending,
    error: result.isError && !notFound,
    fetching: result.isFetching,
    refreshing: result.isFetching && !result.isPending,
    refetch: () => void result.refetch(),
  };
}

/** The staff ledger (Super Admin / Admin) — one server page with totals and filter options. */
export function useTransactionList(query: LedgerListQuery) {
  return view(
    useQuery({
      queryKey: ["transactions", "list", query],
      queryFn: () => transactionsApi.list(query),
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

export function useTransaction(id: string | null) {
  return view(
    useQuery({
      queryKey: ["transactions", "detail", id],
      queryFn: () => transactionsApi.get(id!),
      enabled: id !== null,
      retry: false,
    }),
  );
}

/** The signed-in affiliate's / sales agent's own wallet statement. */
export function usePartnerLedger(query: PartnerLedgerQuery) {
  return view(
    useQuery({
      queryKey: ["transactions", "partner", query],
      queryFn: () => transactionsApi.partnerList(query),
      placeholderData: keepPreviousData,
    }),
  );
}

export function usePartnerTransaction(id: string | null) {
  return view(
    useQuery({
      queryKey: ["transactions", "partner-entry", id],
      queryFn: () => transactionsApi.partnerGet(id!),
      enabled: Boolean(id),
      retry: false,
    }),
  );
}
