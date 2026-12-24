import { Download, Lock, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { errorMessage } from "@/api/client";
import { helpApi, type SupportMessage } from "@/api/help";
import { cn } from "@/lib/utils";
import { fileSize, supportDate } from "./supportMeta";

/**
 * A support request's history, oldest first: messages, staff replies, status changes and — in
 * the staff inbox only — internal notes (the requester's API never returns them).
 */
export function RequestThread({ thread }: { thread: SupportMessage[] }) {
  return (
    <ol className="space-y-3" aria-label="Conversation">
      {thread.map((m) =>
        m.kind === "status" ? (
          <li key={m.id} className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
            <RefreshCw className="size-3.5 shrink-0" aria-hidden="true" />
            <span>
              {m.statusText}
              {m.mine ? "" : ` · ${m.author}`} · {supportDate(m.at)}
            </span>
          </li>
        ) : (
          <li
            key={m.id}
            className={cn(
              "rounded-xl border p-3.5",
              m.internal
                ? "border-warning/40 bg-warning-soft/40"
                : m.side === "staff"
                  ? "border-primary/20 bg-primary-soft/40"
                  : "border-border bg-card",
            )}
          >
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="flex items-center gap-1.5 font-semibold">
                {m.internal ? <Lock className="size-3.5" aria-hidden="true" /> : null}
                {m.author}
                {m.internal ? (
                  <span className="font-normal text-muted-foreground">· internal note</span>
                ) : null}
              </span>
              <time className="shrink-0 text-muted-foreground">{supportDate(m.at)}</time>
            </div>
            <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed">
              {m.body}
            </p>
            {m.attachments.length ? (
              <ul className="mt-2.5 flex flex-wrap gap-2" aria-label="Attachments">
                {m.attachments.map((a) => (
                  <li key={a.id}>
                    <button
                      type="button"
                      onClick={() =>
                        void helpApi
                          .download(a.id)
                          .catch((e) => toast.error(errorMessage(e, "Couldn't download the file.")))
                      }
                      className="inline-flex max-w-[16rem] items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 text-xs hover:border-primary/40 hover:text-primary"
                    >
                      <Download className="size-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{a.name}</span>
                      <span className="shrink-0 text-muted-foreground">{fileSize(a.size)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ),
      )}
    </ol>
  );
}
