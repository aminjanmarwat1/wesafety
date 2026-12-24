import { useMemo } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/api/client";
import { payoutApi, type PayoutListParams, type PayoutRequestInput } from "@/api/payouts";

/** Pages read and change payouts only through these hooks (real API, MySQL). */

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

export function usePayoutOptions(enabled = true) {
  return view(
    useQuery({
      queryKey: ["payouts", "options"],
      queryFn: () => payoutApi.options(),
      retry: false,
      enabled,
    }),
  );
}

// ---------------------------------------------------------------- the signed-in affiliate

export function useMyPayouts(params: Omit<PayoutListParams, "affiliate" | "source">) {
  return view(
    useQuery({
      queryKey: ["payouts", "mine", params],
      queryFn: () => payoutApi.mine(params),
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

export function useMyPayout(id: string | null) {
  return view(
    useQuery({
      queryKey: ["payouts", "mine-detail", id],
      queryFn: () => payoutApi.mineGet(id!),
      enabled: id !== null,
      retry: false,
    }),
  );
}

// ---------------------------------------------------------------- staff

export function usePayouts(params: PayoutListParams, enabled = true) {
  return view(
    useQuery({
      queryKey: ["payouts", "list", params],
      queryFn: () => payoutApi.list(params),
      placeholderData: keepPreviousData,
      retry: false,
      enabled,
    }),
  );
}

export function usePayoutStats(enabled = true) {
  return view(
    useQuery({
      queryKey: ["payouts", "stats"],
      queryFn: () => payoutApi.stats(),
      retry: false,
      enabled,
    }),
  );
}

export function usePayoutDetail(id: string | null) {
  return view(
    useQuery({
      queryKey: ["payouts", "detail", id],
      queryFn: () => payoutApi.get(id!),
      enabled: id !== null,
      retry: false,
    }),
  );
}

/** Payouts move wallet balances, so wallet and affiliate views refresh too. */
const KEYS = ["payouts", "wallets", "affiliates", "affiliate-me"];

export function usePayoutMutations() {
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
      request: (input: PayoutRequestInput) => run(payoutApi.request(input)),
      cancelOwn: (id: string, reason = "") => run(payoutApi.mineCancel(id, reason)),
      create: (input: {
        affiliate: string;
        amount: string;
        notes?: string;
        idempotencyKey: string;
      }) => run(payoutApi.create(input)),
      review: (id: string) => run(payoutApi.review(id)),
      approve: (id: string, note = "") => run(payoutApi.approve(id, note)),
      reject: (id: string, reason: string) => run(payoutApi.reject(id, reason)),
      cancel: (id: string, reason: string) => run(payoutApi.cancel(id, reason)),
      process: (id: string, reference = "") => run(payoutApi.process(id, reference)),
      complete: (id: string, reference: string) => run(payoutApi.complete(id, reference)),
      fail: (id: string, reason: string) => run(payoutApi.fail(id, reason)),
    };
  }, [queryClient]);
}
