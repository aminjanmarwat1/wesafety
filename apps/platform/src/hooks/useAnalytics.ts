import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { analyticsApi, type AnalyticsFilters } from "@/api/analytics";
import type { DashboardRange } from "@/services/adminDashboardApi";

/** Pages read analytics and dashboard figures only through these hooks, never the API directly. */

function view<T>(result: {
  data: T | undefined;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  refetch: () => unknown;
}) {
  return {
    data: result.data,
    loading: result.isPending,
    error: result.isError,
    refreshing: result.isFetching && !result.isPending,
    refetch: () => void result.refetch(),
  };
}

export function useAnalyticsOptions() {
  return view(
    useQuery({
      queryKey: ["analytics", "options"],
      queryFn: () => analyticsApi.options(),
      staleTime: 5 * 60_000,
      retry: false,
    }),
  );
}

export function useAnalytics(filters: AnalyticsFilters) {
  return view(
    useQuery({
      queryKey: ["analytics", "data", filters],
      queryFn: () => analyticsApi.analytics(filters),
      placeholderData: keepPreviousData,
      retry: false,
    }),
  );
}

/** The Admin dashboard for a date range. */
export function useAdminDashboard(range: DashboardRange) {
  return view(
    useQuery({
      queryKey: ["analytics", "dashboard", range.preset, range.from, range.to],
      queryFn: () => analyticsApi.dashboard(range),
      placeholderData: keepPreviousData,
      staleTime: 60_000,
      retry: false,
    }),
  );
}

/** The Super Admin dashboard's overview widgets (last 30 days). */
export function useDashboardOverview() {
  return view(
    useQuery({
      queryKey: ["analytics", "overview"],
      queryFn: () => analyticsApi.overview(),
      staleTime: 60_000,
      retry: false,
    }),
  );
}
