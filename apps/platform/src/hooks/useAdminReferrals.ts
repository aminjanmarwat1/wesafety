import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { referralsApi, type ReferralRewardsParams } from "@/api/referrals";

/**
 * Referral rewards (Core PHP API): the commissions affiliates earned through referrals. The
 * referral list, detail and review actions live in `useAffiliates.ts`.
 */
export function useReferralRewards(params: ReferralRewardsParams) {
  const result = useQuery({
    queryKey: ["referrals", "rewards", params],
    queryFn: () => referralsApi.rewards(params),
    placeholderData: keepPreviousData,
    retry: false,
  });
  return {
    data: result.data,
    loading: result.isPending,
    error: result.isError,
    refreshing: result.isFetching && !result.isPending,
    refetch: () => void result.refetch(),
  };
}
