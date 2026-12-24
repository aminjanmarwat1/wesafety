import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { activityApi, type ActivityQuery } from "@/api/activity";

/** The activity feed (real audit trail), filtered and paginated on the server. */
export function useActivity(query: ActivityQuery, enabled = true) {
  const result = useQuery({
    queryKey: ["activity", query],
    queryFn: () => activityApi.list(query),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    enabled,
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
