import { useMemo } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/api/client";
import {
  walletApi,
  type AdjustmentInput,
  type WalletListParams,
  type WalletTxnParams,
} from "@/api/wallet";

/** Pages read and change wallets only through these hooks (real API, MySQL). */

function view<T>(q: {
  data: T | undefined;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  refetch: () => unknown;
  error: unknown;
}) {
  return {
    data: q.data,
    loading: q.isPending,
    error: q.isError,
    notFound: q.error instanceof ApiError && q.error.status === 404,
    forbidden: q.error instanceof ApiError && q.error.status === 403,
    fetching: q.isFetching,
    refreshing: q.isFetching && !q.isPending,
    refetch: () => void q.refetch(),
  };
}

// ---------------------------------------------------------------- the signed-in affiliate

export function useMyWallet(enabled = true) {
  return view(
    useQuery({
      queryKey: ["wallets", "mine"],
      queryFn: () => walletApi.mine(),
      retry: false,
      enabled,
    }),
  );
}

export function useMyWalletTransactions(params: Omit<WalletTxnParams, "affiliate">) {
  return view(
    useQuery({
      queryKey: ["wallets", "mine-transactions", params],
      queryFn: () => walletApi.mineTransactions(params),
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

// ---------------------------------------------------------------- staff

export function useWallets(params: WalletListParams, enabled = true) {
  return view(
    useQuery({
      queryKey: ["wallets", "list", params],
      queryFn: () => walletApi.list(params),
      placeholderData: keepPreviousData,
      retry: false,
      enabled,
    }),
  );
}

export function useWalletStats(enabled = true) {
  return view(
    useQuery({
      queryKey: ["wallets", "stats"],
      queryFn: () => walletApi.stats(),
      retry: false,
      enabled,
    }),
  );
}

export function useWalletDetail(id: string | null) {
  return view(
    useQuery({
      queryKey: ["wallets", "detail", id],
      queryFn: () => walletApi.get(id!),
      enabled: id !== null,
      retry: false,
    }),
  );
}

/** The ledger of one wallet (id) or of all wallets (null). */
export function useWalletTransactions(id: string | null, params: WalletTxnParams, enabled = true) {
  return view(
    useQuery({
      queryKey: ["wallets", "transactions", id, params],
      queryFn: () =>
        id === null ? walletApi.transactions(params) : walletApi.walletTransactions(id, params),
      placeholderData: keepPreviousData,
      retry: false,
      enabled,
    }),
  );
}

/** Wallet changes also move the affiliate profile's wallet summary. */
const KEYS = ["wallets", "affiliates", "affiliate-me"];

export function useWalletMutations() {
  const queryClient = useQueryClient();
  return useMemo(() => {
    async function run<R>(request: Promise<R>): Promise<R> {
      const result = await request;
      await Promise.all(
        KEYS.map((key) => queryClient.invalidateQueries({ queryKey: [key], refetchType: "all" })),
      );
      return result;
    }
    return {
      adjust: (id: string, input: AdjustmentInput) => run(walletApi.adjust(id, input)),
      hold: (id: string, reason: string) => run(walletApi.setStatus(id, "on_hold", reason)),
      release: (id: string, reason = "") => run(walletApi.setStatus(id, "active", reason)),
    };
  }, [queryClient]);
}
