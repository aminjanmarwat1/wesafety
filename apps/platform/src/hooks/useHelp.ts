import { useMemo } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  helpApi,
  type InboxParams,
  type SupportMessage,
  type SupportRequestInput,
  type SupportStatus,
} from "@/api/help";

/**
 * Help & Support for every portal: the Help settings, the signed-in user's own support requests
 * and (for staff with support.view) the support inbox. Files are uploaded right after the message
 * they belong to is sent.
 */

const KEY = "help";

function view<T>(q: {
  data: T | undefined;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  refetch: () => unknown;
}) {
  return {
    data: q.data,
    loading: q.isPending,
    error: q.isError,
    fetching: q.isFetching,
    refetch: () => void q.refetch(),
  };
}

export function useHelpMeta() {
  return view(
    useQuery({
      queryKey: [KEY, "meta"],
      queryFn: helpApi.meta,
      staleTime: 5 * 60_000,
      retry: false,
    }),
  );
}

export function useMyRequests(enabled = true) {
  return view(
    useQuery({ queryKey: [KEY, "mine"], queryFn: () => helpApi.mine(), enabled, retry: false }),
  );
}

export function useMyRequest(id: string | null) {
  return view(
    useQuery({
      queryKey: [KEY, "mine", id],
      queryFn: () => helpApi.get(id ?? ""),
      enabled: Boolean(id),
      retry: false,
    }),
  );
}

export function useSupportInbox(params: InboxParams, enabled = true) {
  return view(
    useQuery({
      queryKey: [KEY, "inbox", params],
      queryFn: () => helpApi.inbox(params),
      enabled,
      retry: false,
      placeholderData: keepPreviousData,
    }),
  );
}

export function useInboxRequest(id: string | null) {
  return view(
    useQuery({
      queryKey: [KEY, "inbox", "detail", id],
      queryFn: () => helpApi.inboxGet(id ?? ""),
      enabled: Boolean(id),
      retry: false,
    }),
  );
}

/** Uploads files to a just-sent message; returns the names that couldn't be attached. */
async function attachAll(message: SupportMessage | undefined, files: File[]) {
  const failed: string[] = [];
  if (!message) return files.map((f) => f.name);
  for (const f of files) {
    try {
      await helpApi.attach(message.id, f);
    } catch {
      failed.push(f.name);
    }
  }
  return failed;
}

const lastOwnMessage = (thread: SupportMessage[]) =>
  [...thread].reverse().find((m) => m.mine && m.kind === "message");

export function useHelpActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    const refresh = () => qc.invalidateQueries({ queryKey: [KEY], refetchType: "all" });
    return {
      /** Sends a request, then its files. `failedFiles` lists any file that couldn't be attached. */
      async create(input: SupportRequestInput, files: File[] = []) {
        const detail = await helpApi.create(input);
        const failedFiles = await attachAll(detail.thread[0], files);
        await refresh();
        return { request: detail.request, failedFiles };
      },
      async followUp(id: string, message: string, files: File[] = []) {
        const detail = await helpApi.followUp(id, message);
        const failedFiles = await attachAll(lastOwnMessage(detail.thread), files);
        await refresh();
        return { failedFiles };
      },
      async resolve(id: string) {
        await helpApi.resolve(id);
        await refresh();
      },
      // Staff inbox.
      async reply(id: string, message: string, status: SupportStatus, files: File[] = []) {
        const detail = await helpApi.reply(id, message, status);
        const failedFiles = await attachAll(lastOwnMessage(detail.thread), files);
        await refresh();
        return { failedFiles };
      },
      async note(id: string, note: string) {
        await helpApi.note(id, note);
        await refresh();
      },
      async setStatus(id: string, status: SupportStatus) {
        await helpApi.setStatus(id, status);
        await refresh();
      },
    };
  }, [qc]);
}
