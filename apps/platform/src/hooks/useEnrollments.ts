import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { enrollmentsApi, type EnrollmentListParams } from "@/api/enrollments";

/**
 * Super Admin Enrollments page data (Core PHP API). Writes use `useEnrollmentMutations` from
 * `useAdminEnrollments.ts`, which refreshes both portals.
 */

export function useEnrollmentsPage(params: EnrollmentListParams) {
  const result = useQuery({
    queryKey: ["enrollments", "list", params],
    queryFn: () => enrollmentsApi.list(params),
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

export function useEnrollmentDossier(id: string | null) {
  const result = useQuery({
    queryKey: ["enrollments", "detail", id],
    queryFn: () => enrollmentsApi.get(id!),
    enabled: id !== null,
    retry: false,
  });
  return {
    data: result.data,
    loading: id !== null && result.isPending,
    error: result.isError,
    refetch: () => void result.refetch(),
  };
}
