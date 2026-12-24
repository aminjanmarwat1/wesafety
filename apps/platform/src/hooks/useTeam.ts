import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { rolesApi } from "@/api/roles";
import { teamApi, type MemberInput, type NewMemberInput, type TeamListQuery } from "@/api/team";

/** One page of members (server-side search, filters, sort and paging) plus team-wide counts. */
export function useTeamMembers(query: TeamListQuery) {
  const q = useQuery({
    queryKey: ["team", "members", query],
    queryFn: () => teamApi.list(query),
    // Keep the current rows on screen while the next page / filter loads.
    placeholderData: keepPreviousData,
  });
  return {
    data: q.data,
    loading: q.isPending,
    fetching: q.isFetching,
    error: q.isError,
    refetch: () => void q.refetch(),
  };
}

export function useTeamMember(id: string | null) {
  const q = useQuery({
    queryKey: ["team", "member", id],
    queryFn: () => teamApi.member(id!),
    enabled: Boolean(id),
  });
  return {
    data: q.data,
    loading: q.isPending && Boolean(id),
    error: q.isError,
    refetch: () => void q.refetch(),
  };
}

/** A member's assigned roles, portals and permission summary (Stage 1.3.2). */
export function useTeamMemberRoles(id: string | null) {
  const q = useQuery({
    queryKey: ["team", "member", id, "roles"],
    queryFn: () => teamApi.roles(id!),
    enabled: Boolean(id),
  });
  return {
    data: q.data,
    loading: q.isPending && Boolean(id),
    error: q.isError,
    refetch: () => void q.refetch(),
  };
}

/** Every role with its permissions (Stage 1.3.4: data and rules come from the API). */
export function useTeamRoles() {
  const q = useQuery({ queryKey: ["team", "roles"], queryFn: rolesApi.list });
  return { data: q.data, loading: q.isPending, error: q.isError, refetch: () => void q.refetch() };
}

/** The central permission catalogue (labels, portal scope, sensitive, not checked yet). */
export function usePermissionCatalogue() {
  const q = useQuery({
    queryKey: ["team", "permission-catalogue"],
    queryFn: rolesApi.catalogue,
    staleTime: 5 * 60_000,
  });
  return { data: q.data, loading: q.isPending, error: q.isError, refetch: () => void q.refetch() };
}

/** The latest permission changes of one role (audit log). */
export function useRoleHistory(slug: string) {
  const q = useQuery({
    queryKey: ["team", "role-history", slug],
    queryFn: () => rolesApi.history(slug),
  });
  return { data: q.data, loading: q.isPending, error: q.isError };
}

/** All Team mutations; each refreshes every Team query. */
export function useTeamActions() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["team"], refetchType: "all" });
  return {
    create: useMutation({
      mutationFn: (input: NewMemberInput) => teamApi.create(input),
      onSuccess: refresh,
    }),
    update: useMutation({
      mutationFn: ({ id, input }: { id: string; input: MemberInput }) => teamApi.update(id, input),
      onSuccess: refresh,
    }),
    setStatus: useMutation({
      mutationFn: ({ id, status }: { id: string; status: "active" | "inactive" }) =>
        teamApi.setStatus(id, status),
      onSuccess: refresh,
    }),
    resetPassword: useMutation({
      mutationFn: ({ id, temporaryPassword }: { id: string; temporaryPassword: string }) =>
        teamApi.resetPassword(id, temporaryPassword),
      onSuccess: refresh,
    }),
    remove: useMutation({ mutationFn: (id: string) => teamApi.remove(id), onSuccess: refresh }),
    restore: useMutation({ mutationFn: (id: string) => teamApi.restore(id), onSuccess: refresh }),
    grantRole: useMutation({
      mutationFn: ({ id, role, confirm }: { id: string; role: string; confirm: boolean }) =>
        teamApi.grantRole(id, role, confirm),
      onSuccess: refresh,
    }),
    revokeRole: useMutation({
      mutationFn: ({ id, role }: { id: string; role: string }) => teamApi.revokeRole(id, role),
      onSuccess: refresh,
    }),
    savePermissions: useMutation({
      mutationFn: ({
        role,
        permissions,
        version,
        confirm,
      }: {
        role: string;
        permissions: string[];
        version: string;
        confirm: boolean;
      }) => rolesApi.save(role, permissions, version, confirm),
      onSuccess: refresh,
    }),
  };
}
