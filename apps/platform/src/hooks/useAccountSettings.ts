import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/api/client";
import { authApi, DEFAULT_PASSWORD_POLICY } from "@/api/auth";
import {
  accountApi,
  platformSettingsApi,
  type AccountPreferencesView,
  type PlatformSettingsSection,
  type PlatformSettingsSections,
  type StaffProfile,
} from "@/api/settings";
import { FieldError } from "@/services/adminStudentsApi";

/**
 * The signed-in user's own account settings in every portal: security and sessions, preferences,
 * the staff profile and the read-only platform values. The server is the source of truth.
 */

const KEY = "account";

function view<T>(result: {
  data: T | undefined;
  isPending: boolean;
  isError: boolean;
  refetch: () => unknown;
}) {
  return {
    data: result.data,
    loading: result.isPending,
    error: result.isError,
    refetch: () => void result.refetch(),
  };
}

export function useAccountSecurity(enabled = true) {
  return view(
    useQuery({
      queryKey: [KEY, "security"],
      queryFn: accountApi.security,
      enabled,
      retry: false,
    }),
  );
}

/** Password change (the existing auth endpoint) and session sign-out; both refresh security. */
export function useSecurityActions() {
  const queryClient = useQueryClient();
  return useMemo(() => {
    const refresh = () =>
      queryClient.invalidateQueries({ queryKey: [KEY, "security"], refetchType: "all" });
    return {
      changePassword: async (input: { current: string; next: string; confirm: string }) => {
        const user = await authApi.changePassword(input.current, input.next, input.confirm);
        await refresh();
        return user;
      },
      revokeSessions: async (ids: string[] | "others") => {
        const r = await accountApi.revokeSessions(ids);
        queryClient.setQueryData([KEY, "security"], r.security);
        return r.revoked;
      },
    };
  }, [queryClient]);
}

export function useAccountPreferences<P>(enabled = true) {
  return view(
    useQuery({
      queryKey: [KEY, "preferences"],
      queryFn: () => accountApi.preferences<P>(),
      enabled,
      retry: false,
      staleTime: 5 * 60_000,
    }),
  );
}

export function useSavePreferences<P>() {
  const queryClient = useQueryClient();
  return useMemo(
    () =>
      async <K extends keyof P & string>(section: K, value: P[K]) => {
        const saved = await accountApi.savePreferences<P, K>(section, value);
        queryClient.setQueryData<AccountPreferencesView<P>>([KEY, "preferences"], saved);
        return saved;
      },
    [queryClient],
  );
}

export function useStaffProfile(enabled = true) {
  return view(
    useQuery({ queryKey: [KEY, "profile"], queryFn: accountApi.profile, enabled, retry: false }),
  );
}

export function useStaffProfileActions() {
  const queryClient = useQueryClient();
  return useMemo(() => {
    const set = (p: StaffProfile) => {
      queryClient.setQueryData([KEY, "profile"], p);
      return p;
    };
    return {
      updateProfile: (input: { phone: string; city: string }) =>
        accountApi.updateProfile(input).then(set),
      setPhoto: (photo: string | null) => accountApi.setPhoto(photo).then(set),
    };
  }, [queryClient]);
}

export function useProgrammeRules(enabled = true) {
  return view(
    useQuery({
      queryKey: [KEY, "programme"],
      queryFn: platformSettingsApi.programme,
      enabled,
      retry: false,
      staleTime: 10 * 60_000,
    }),
  );
}

export function usePlatformSettings(enabled = true) {
  return view(
    useQuery({
      queryKey: [KEY, "platform"],
      queryFn: platformSettingsApi.get,
      enabled,
      retry: false,
      staleTime: 10 * 60_000,
    }),
  );
}

/** Super Admin: saves one platform settings section (a 422 becomes a FieldError on its field). */
export function useSavePlatformSettings() {
  const queryClient = useQueryClient();
  return useMemo(
    () =>
      async <K extends PlatformSettingsSection>(section: K, value: PlatformSettingsSections[K]) => {
        try {
          const saved = await platformSettingsApi.save(section, value);
          queryClient.setQueryData([KEY, "platform"], saved);
          // Everything that reads these values from the server picks up the change.
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ["public-settings"] }),
            queryClient.invalidateQueries({ queryKey: ["auth", "password-policy"] }),
            queryClient.invalidateQueries({ queryKey: [KEY, "security"] }),
          ]);
          return saved;
        } catch (e) {
          if (e instanceof ApiError && e.firstField) throw new FieldError(...e.firstField);
          throw e;
        }
      },
    [queryClient],
  );
}

/** Platform name and whether public sign-up / partner applications are open (no sign-in needed). */
export function usePublicSettings() {
  return useQuery({
    queryKey: ["public-settings"],
    queryFn: platformSettingsApi.public,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** Platform and organisation names for the sign-in pages (Super Admin → Settings → Identity). */
export function usePlatformNames() {
  const data = usePublicSettings().data;
  return {
    platformName: data?.platformName || "TST Partner Education Platform",
    organizationName: data?.organizationName || "TST Education",
  };
}

/** The server's current password policy (the Super Admin can change it); defaults until loaded. */
export function usePasswordPolicy() {
  return (
    useQuery({
      queryKey: ["auth", "password-policy"],
      queryFn: authApi.passwordPolicy,
      staleTime: 5 * 60_000,
    }).data ?? DEFAULT_PASSWORD_POLICY
  );
}
