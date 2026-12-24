import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { applicationsApi, type ApplicationAccessChange } from "@/api/applications";

/** Stage 1.3.3: the application catalogue (Super Admin). */
export function useApplicationCatalogue() {
  const q = useQuery({
    queryKey: ["applications", "catalogue"],
    queryFn: applicationsApi.catalogue,
  });
  return { data: q.data, loading: q.isPending, error: q.isError, refetch: () => void q.refetch() };
}

/** Accounts matching a search (at least 2 characters). */
export function useApplicationUserSearch(query: string) {
  const term = query.trim();
  const q = useQuery({
    queryKey: ["applications", "users", term],
    queryFn: () => applicationsApi.searchUsers(term),
    enabled: term.length >= 2,
  });
  return { data: q.data, loading: q.isFetching && term.length >= 2, error: q.isError };
}

/** One account's resolved application access. */
export function useUserApplications(id: string | null) {
  const q = useQuery({
    queryKey: ["applications", "user", id],
    queryFn: () => applicationsApi.forUser(id!),
    enabled: Boolean(id),
  });
  return {
    data: q.data,
    loading: q.isPending && Boolean(id),
    error: q.isError,
    refetch: () => void q.refetch(),
  };
}

/** Grant / revoke / reset; refreshes application and Team queries (the member timeline shows the change). */
export function useApplicationActions() {
  const qc = useQueryClient();
  return {
    set: useMutation({
      mutationFn: ({
        id,
        app,
        access,
        confirm,
      }: {
        id: string;
        app: string;
        access: ApplicationAccessChange;
        confirm: boolean;
      }) => applicationsApi.set(id, app, access, confirm),
      onSuccess: () => {
        void qc.invalidateQueries({ queryKey: ["applications"], refetchType: "all" });
        void qc.invalidateQueries({ queryKey: ["team"], refetchType: "all" });
      },
    }),
  };
}
