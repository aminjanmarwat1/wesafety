import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { adminProfileApi, type ContactInput } from "@/services/adminProfileApi";

/** The signed-in staff member's profile (real API). Shared by the profile page and the header. */
export function useAdminProfile() {
  const q = useQuery({
    queryKey: ["admin-profile"],
    queryFn: () => adminProfileApi.get(),
    retry: false,
  });
  return {
    data: q.data,
    loading: q.isPending,
    error: q.isError,
    refetch: () => void q.refetch(),
  };
}

export function useProfileMutations() {
  const queryClient = useQueryClient();
  return useMemo(() => {
    async function run<R>(request: Promise<R>): Promise<R> {
      const result = await request;
      await queryClient.invalidateQueries({ queryKey: ["admin-profile"], refetchType: "all" });
      await queryClient.invalidateQueries({ queryKey: ["account"], refetchType: "all" });
      return result;
    }
    return {
      setPhoto: (photo: string | null) => run(adminProfileApi.setPhoto(photo)),
      updateContact: (input: ContactInput) => run(adminProfileApi.updateContact(input)),
      changePassword: (input: { current: string; next: string; confirm: string }) =>
        run(adminProfileApi.changePassword(input)),
      revokeSession: (id: string) => run(adminProfileApi.revokeSession(id)),
      revokeOtherSessions: () => run(adminProfileApi.revokeOtherSessions()),
    };
  }, [queryClient]);
}
