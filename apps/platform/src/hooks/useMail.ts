import { useMemo } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/api/client";
import { mailApi, type MailDeliveryFilter, type MailSettingsInput } from "@/api/mail";
import { FieldError } from "@/services/adminStudentsApi";

/** Super Admin mail settings and delivery log (server is the source of truth). */
const KEY = "mail-settings";

export function useMailSettings() {
  return useQuery({ queryKey: [KEY], queryFn: mailApi.get, retry: false });
}

export function useMailDeliveries(status: MailDeliveryFilter, page: number) {
  return useQuery({
    queryKey: [KEY, "deliveries", status, page],
    queryFn: () => mailApi.deliveries({ status, page }),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useMailActions() {
  const queryClient = useQueryClient();
  return useMemo(() => {
    const refresh = () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: [KEY] }),
        // The sign-in pages' "Forgot password" and the notification settings follow this switch.
        queryClient.invalidateQueries({ queryKey: ["public-settings"] }),
      ]);
    return {
      /** A 422 becomes a FieldError on its field. */
      save: async (input: MailSettingsInput) => {
        try {
          const s = await mailApi.save(input);
          queryClient.setQueryData([KEY], s);
          await refresh();
          return s;
        } catch (e) {
          if (e instanceof ApiError && e.firstField) throw new FieldError(...e.firstField);
          throw e;
        }
      },
      testConnection: async () => {
        const r = await mailApi.testConnection();
        queryClient.setQueryData([KEY], r.settings);
        return r;
      },
      sendTest: async (to: string) => {
        const r = await mailApi.sendTest(to);
        queryClient.setQueryData([KEY], r.settings);
        await queryClient.invalidateQueries({ queryKey: [KEY, "deliveries"] });
        return r;
      },
      retry: async (id: string) => {
        await mailApi.retry(id);
        await refresh();
      },
    };
  }, [queryClient]);
}
