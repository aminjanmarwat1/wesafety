import { useState } from "react";
import { CheckCircle2, Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { errorMessage } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, ErrorState } from "@/components/common/states";
import { useHelpActions, useHelpMeta, useMyRequest } from "@/hooks/useHelp";
import { ToneBadge } from "../admin/affiliates/AffiliateBits";
import { AttachmentPicker } from "./AttachmentPicker";
import { RequestThread } from "./RequestThread";
import { PRIORITY_TONE, STATUS_TONE, supportDate } from "./supportMeta";

/** One of your own support requests: the conversation, a follow-up message and "resolved". */
export function RequestDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useMyRequest(id);
  const meta = useHelpMeta().data;
  const actions = useHelpActions();
  const [message, setMessage] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<"send" | "resolve" | null>(null);
  const d = q.data;

  async function send() {
    if (!id || message.trim().length < 2) {
      toast.error("Write a message first.");
      return;
    }
    setBusy("send");
    try {
      const { failedFiles } = await actions.followUp(id, message.trim(), files);
      setMessage("");
      setFiles([]);
      if (failedFiles.length)
        toast.error(`Sent, but these files couldn't be attached: ${failedFiles.join(", ")}`);
      else toast.success("Message sent to TST Support.");
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't send your message."));
    } finally {
      setBusy(null);
    }
  }
  async function resolve() {
    if (!id) return;
    setBusy("resolve");
    try {
      await actions.resolve(id);
      toast.success("Marked as resolved. Reply any time to reopen it.");
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't update the request."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Sheet
      open={Boolean(id)}
      onOpenChange={(open) => {
        if (!open) {
          setMessage("");
          setFiles([]);
          onClose();
        }
      }}
    >
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-background p-0 sm:max-w-lg">
        {q.error ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Support request</SheetTitle>
            <ErrorState
              title="We couldn't load this request"
              description="It may not exist, or it isn't yours."
              onRetry={q.refetch}
            />
          </div>
        ) : !d ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading support request</SheetTitle>
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-40" />
            <Skeleton className="h-28" />
          </div>
        ) : (
          <>
            <div className="border-b border-border px-5 py-4">
              <SheetTitle className="pr-8 text-base">{d.request.subject}</SheetTitle>
              <SheetDescription className="mt-1 text-xs">
                <span className="font-mono">{d.request.id}</span> · {d.request.categoryLabel} · sent{" "}
                {supportDate(d.request.createdAt)}
              </SheetDescription>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <ToneBadge tone={STATUS_TONE[d.request.status]} label={d.request.statusLabel} />
                <ToneBadge
                  tone={PRIORITY_TONE[d.request.priority]}
                  label={`${d.request.priorityLabel} priority`}
                />
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              {d.thread.length ? (
                <RequestThread thread={d.thread} />
              ) : (
                <EmptyState title="No messages" />
              )}
            </div>
            <div className="space-y-3 border-t border-border px-5 py-4">
              <label htmlFor="support-follow-up" className="text-xs font-medium">
                {d.request.status === "resolved" ? "Reply to reopen this request" : "Add a message"}
              </label>
              <Textarea
                id="support-follow-up"
                rows={3}
                maxLength={2000}
                value={message}
                disabled={busy !== null}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Write to TST Support…"
              />
              {meta ? (
                <AttachmentPicker
                  id="support-follow-up-files"
                  files={files}
                  onChange={setFiles}
                  rules={meta.attachments}
                  disabled={busy !== null}
                />
              ) : null}
              <div className="flex flex-wrap justify-end gap-2">
                {d.canResolve ? (
                  <Button variant="outline" disabled={busy !== null} onClick={() => void resolve()}>
                    {busy === "resolve" ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="size-4" />
                    )}
                    Mark as resolved
                  </Button>
                ) : null}
                <Button disabled={busy !== null} onClick={() => void send()}>
                  {busy === "send" ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Send className="size-4" />
                  )}
                  Send
                </Button>
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
