import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/api/client";
import { enquiriesApi, type AssignTarget, type EnquiryListQuery } from "@/api/enquiries";

/**
 * Website enquiries hold personal data, so it is never written to browser storage, and it is dropped from
 * memory as soon as no screen shows it (gcTime 0) instead of staying cached for the rest of the session.
 * A refusal or a missing record (4xx) is shown at once instead of being retried.
 */
const PERSONAL = {
  gcTime: 0,
  retry: (failures: number, e: Error) =>
    !(e instanceof ApiError && e.status >= 400 && e.status < 500) && failures < 2,
} as const;

/** One page of the inbox (search, filters, sort and paging run in the API) plus counts by status. */
export function useEnquiryList(query: EnquiryListQuery) {
  const q = useQuery({
    queryKey: ["enquiries", "list", query],
    queryFn: () => enquiriesApi.list(query),
    placeholderData: keepPreviousData,
    ...PERSONAL,
  });
  return {
    data: q.data,
    loading: q.isPending,
    fetching: q.isFetching,
    error: q.error,
    refetch: () => void q.refetch(),
  };
}

export function useEnquiry(id: string | null) {
  const q = useQuery({
    queryKey: ["enquiries", "detail", id],
    queryFn: () => enquiriesApi.show(id!),
    enabled: Boolean(id),
    ...PERSONAL,
  });
  return {
    data: q.data,
    loading: q.isPending && Boolean(id),
    fetching: q.isFetching,
    error: q.error,
    refetch: () => void q.refetch(),
  };
}

/** Sales agents an enquiry can be assigned to (the API applies the same rule when assigning). */
export function useEligibleAgents(enabled: boolean) {
  const q = useQuery({
    queryKey: ["enquiries", "agents"],
    queryFn: enquiriesApi.agents,
    enabled,
    staleTime: 30_000,
  });
  return {
    data: q.data?.items,
    loading: q.isPending && enabled,
    error: q.error,
    refetch: () => void q.refetch(),
  };
}

/** Stage 1.3.12: the website course catalogue and its platform course links (no personal data). */
export function useCourseMappings(enabled: boolean) {
  const q = useQuery({
    queryKey: ["enquiries", "courses"],
    queryFn: enquiriesApi.courses,
    enabled,
  });
  return {
    data: q.data,
    loading: q.isPending && enabled,
    error: q.error,
    refetch: () => void q.refetch(),
  };
}

/** Assign and status changes; each refreshes every enquiry query (inbox, counts, details, agents). */
export function useEnquiryActions() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["enquiries"], refetchType: "active" });
  return {
    assign: useMutation({
      mutationFn: ({ id, target }: { id: string; target: AssignTarget }) =>
        enquiriesApi.assign(id, target),
      onSettled: refresh,
    }),
    setStatus: useMutation({
      mutationFn: ({
        id,
        status,
        reason,
      }: {
        id: string;
        status: "closed" | "spam" | "new";
        reason: string;
      }) => enquiriesApi.setStatus(id, status, reason),
      onSettled: refresh,
    }),
    /** Stage 1.3.12: link / unlink a website course (refreshes the inbox's link badges too). */
    mapCourse: useMutation({
      mutationFn: ({ ref, courseId }: { ref: string; courseId: number | null }) =>
        enquiriesApi.mapCourse(ref, courseId),
      onSettled: refresh,
    }),
  };
}
