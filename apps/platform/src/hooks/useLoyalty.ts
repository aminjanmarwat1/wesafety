import { useMemo } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/api/client";
import {
  loyaltyApi,
  type ActivityQuery,
  type AdjustInput,
  type EarnKey,
  type RedemptionQuery,
  type RewardInput,
  type RewardSettingsInput,
  type RewardStatus,
  type RewardsQuery,
} from "@/api/loyalty";

/** Pages read and change loyalty data only through these hooks (real API, MySQL). */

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

const KEY = "loyalty";

export function useLoyaltyOptions(enabled = true) {
  return view(
    useQuery({
      queryKey: [KEY, "options"],
      queryFn: () => loyaltyApi.options(),
      retry: false,
      enabled,
    }),
  );
}

export function useLoyaltyOverview() {
  return view(
    useQuery({ queryKey: [KEY, "overview"], queryFn: () => loyaltyApi.overview(), retry: false }),
  );
}

export function useLoyaltyActivity(query: ActivityQuery) {
  return view(
    useQuery({
      queryKey: [KEY, "activity", query],
      queryFn: () => loyaltyApi.activity(query),
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

export function useLoyaltyMembers(
  params: Record<string, string | number | undefined>,
  enabled = true,
) {
  return view(
    useQuery({
      queryKey: [KEY, "members", params],
      queryFn: () => loyaltyApi.members(params),
      placeholderData: keepPreviousData,
      retry: false,
      enabled,
    }),
  );
}

/** Members for the adjustment picker (search as you type, server-side). */
export function useMemberOptions(enabled: boolean, search = "") {
  const q = useQuery({
    queryKey: [KEY, "member-options", search],
    queryFn: () => loyaltyApi.members({ search, per_page: 50, sort: "name", direction: "asc" }),
    placeholderData: keepPreviousData,
    retry: false,
    enabled,
  });
  return view({
    ...q,
    data: q.data?.items.map((m) => ({
      id: m.id,
      name: m.name,
      email: m.email,
      tier: m.tier,
      balance: m.balance,
    })),
  });
}

export function useLoyaltyMember(id: string | null) {
  return view(
    useQuery({
      queryKey: [KEY, "member", id],
      queryFn: () => loyaltyApi.member(id!),
      enabled: id !== null,
      retry: false,
    }),
  );
}

export function useEarnRules() {
  return view(
    useQuery({ queryKey: [KEY, "rules"], queryFn: () => loyaltyApi.rules(), retry: false }),
  );
}

export function useLoyaltyRewards(query: RewardsQuery) {
  return view(
    useQuery({
      queryKey: [KEY, "rewards", query],
      queryFn: () => loyaltyApi.rewards(query),
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

export function useLoyaltyReward(id: string | null) {
  return view(
    useQuery({
      queryKey: [KEY, "reward", id],
      queryFn: () => loyaltyApi.reward(id!),
      enabled: id !== null,
      retry: false,
    }),
  );
}

export function useRewardSettings() {
  return view(
    useQuery({
      queryKey: [KEY, "reward-settings"],
      queryFn: () => loyaltyApi.settings(),
      retry: false,
    }),
  );
}

export function useRedemptions(query: RedemptionQuery) {
  return view(
    useQuery({
      queryKey: [KEY, "redemptions", query],
      queryFn: () => loyaltyApi.redemptions(query),
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

export function useRedemption(id: string | null) {
  return view(
    useQuery({
      queryKey: [KEY, "redemption", id],
      queryFn: () => loyaltyApi.redemption(id!),
      enabled: id !== null,
      retry: false,
    }),
  );
}

// ---------------------------------------------------------------- the signed-in learner

export function useMyLoyalty() {
  return view(
    useQuery({ queryKey: [KEY, "mine"], queryFn: () => loyaltyApi.mine(), retry: false }),
  );
}

export function useMyPointsHistory(params: {
  type?: string | undefined;
  page: number;
  per_page: number;
}) {
  return view(
    useQuery({
      queryKey: [KEY, "mine-history", params],
      queryFn: () => loyaltyApi.mineTransactions(params),
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

/** Points changes also show on student profiles. */
const KEYS = [KEY, "students", "student"];

export function useLoyaltyMutations() {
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
      adjustPoints: (studentId: string, input: AdjustInput) =>
        run(loyaltyApi.adjust(studentId, input)),
      updateRule: (key: EarnKey, input: { value: number; active: boolean; note: string }) =>
        run(loyaltyApi.updateRule(key, input)),
      createReward: (input: RewardInput) => run(loyaltyApi.createReward(input)),
      updateReward: (id: string, input: RewardInput) => run(loyaltyApi.updateReward(id, input)),
      setRewardStatus: (id: string, status: RewardStatus) =>
        run(loyaltyApi.setRewardStatus(id, status)),
      deleteReward: (id: string) => run(loyaltyApi.deleteReward(id)),
      saveRewardSettings: (input: RewardSettingsInput) => run(loyaltyApi.saveSettings(input)),
      approveRedemption: (id: string, note: string) => run(loyaltyApi.approveRedemption(id, note)),
      completeRedemption: (id: string, note: string) =>
        run(loyaltyApi.completeRedemption(id, note)),
      rejectRedemption: (id: string, reason: string) =>
        run(loyaltyApi.rejectRedemption(id, reason)),
      redeem: (reward: string, idempotencyKey: string) =>
        run(loyaltyApi.redeem(reward, idempotencyKey)),
      cancelOwn: (id: string) => run(loyaltyApi.cancelOwn(id)),
    };
  }, [queryClient]);
}
