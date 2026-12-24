import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Inbox, Loader2, Lock, Search, Send, X } from "lucide-react";
import { toast } from "sonner";
import { errorMessage } from "@/api/client";
import type { InboxParams, InboxStatusFilter, SupportStatus } from "@/api/help";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/states";
import { useHelpActions, useHelpMeta, useInboxRequest, useSupportInbox } from "@/hooks/useHelp";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../admin/affiliates/AffiliateBits";
import { AttachmentPicker } from "./AttachmentPicker";
import { RequestThread } from "./RequestThread";
import { PRIORITY_TONE, STATUS_TONE, supportDate } from "./supportMeta";

type Portal = "admin" | "sa";

const TABS: { value: InboxStatusFilter; label: string; count?: keyof CountKeys }[] = [
  { value: "active", label: "Active", count: "active" },
  { value: "open", label: "Open", count: "open" },
  { value: "in_progress", label: "In progress", count: "in_progress" },
  { value: "waiting", label: "Waiting for reply", count: "waiting" },
  { value: "resolved", label: "Resolved", count: "resolved" },
  { value: "all", label: "All", count: "total" },
];
type CountKeys = Record<
  "active" | "open" | "in_progress" | "waiting" | "resolved" | "total",
  number
>;

/**
 * The support inbox (support.view): requests from learners, affiliates and sales agents — and,
 * for the Super Admin, from Admins. Replies, internal notes and status changes need support.edit.
 */
export function SupportInbox({
  portal,
  openId,
  onOpen,
}: {
  portal: Portal;
  openId: string | null;
  onOpen: (id: string | null) => void;
}) {
  const [status, setStatus] = useState<InboxStatusFilter>("active");
  const [from, setFrom] = useState<NonNullable<InboxParams["portal"]> | "all">("all");
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(draft.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [draft]);
  const q = useSupportInbox({
    status,
    portal: from === "all" ? undefined : from,
    search: search || undefined,
    page,
    per_page: 20,
  });
  const d = q.data;

  return (
    <div className="space-y-4">
      <div className="flex max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1 shadow-card scrollbar-slim">
        {TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            onClick={() => {
              setStatus(t.value);
              setPage(1);
            }}
            aria-pressed={status === t.value}
            className={cn(
              "whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
              status === t.value
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-surface",
            )}
          >
            {t.label}
            {d && t.count ? (
              <span className="ml-1.5 tabular opacity-80">{d.counts[t.count]}</span>
            ) : null}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-card sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Search request ID, subject, name or email…"
            aria-label="Search support requests"
            className="h-9 bg-surface pl-9 pr-9"
          />
          {draft ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setDraft("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          ) : null}
        </div>
        <Select
          value={from}
          onValueChange={(v) => {
            setFrom(v as typeof from);
            setPage(1);
          }}
        >
          <SelectTrigger className="h-9 text-xs sm:w-[170px]" aria-label="Sent by">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Everyone</SelectItem>
            <SelectItem value="student">Learners</SelectItem>
            <SelectItem value="affiliate">Affiliates</SelectItem>
            <SelectItem value="sales_agent">Sales agents</SelectItem>
            {portal === "sa" ? <SelectItem value="admin">Admins</SelectItem> : null}
          </SelectContent>
        </Select>
      </div>

      <div
        className={cn(
          "overflow-hidden rounded-xl border border-border bg-card shadow-card transition-opacity",
          q.fetching && !q.loading && "opacity-60",
        )}
      >
        {q.error ? (
          <div className="py-10">
            <ErrorState title="We couldn't load the inbox" onRetry={q.refetch} />
          </div>
        ) : q.loading || !d ? (
          <LoadingState rows={6} />
        ) : d.items.length === 0 ? (
          <EmptyState
            icon={<Inbox className="size-5" />}
            title={
              search || from !== "all" || status !== "active"
                ? "No requests match"
                : "No open requests"
            }
            description="Support requests sent from the learner, affiliate and sales portals appear here."
          />
        ) : (
          <ul className="divide-y divide-border">
            {d.items.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => onOpen(r.id)}
                  className="flex w-full flex-col gap-2 px-5 py-3.5 text-left outline-none hover:bg-surface/60 focus-visible:bg-surface sm:flex-row sm:items-center sm:gap-4"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{r.subject}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      <span className="font-mono">{r.id}</span> · {r.requester?.name} (
                      {r.requester?.portalLabel}) · {r.categoryLabel}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-wrap items-center gap-2">
                    <ToneBadge tone={PRIORITY_TONE[r.priority]} label={r.priorityLabel} />
                    <ToneBadge tone={STATUS_TONE[r.status]} label={r.statusLabel} />
                    <span className="text-xs text-muted-foreground">
                      {supportDate(r.updatedAt)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {d && d.pagination.totalPages > 1 ? (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Page {d.pagination.page} of {d.pagination.totalPages} · {d.pagination.total} requests
          </span>
          <span className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= d.pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </span>
        </div>
      ) : null}

      <InboxDrawer portal={portal} id={openId} onClose={() => onOpen(null)} />
    </div>
  );
}

function InboxDrawer({
  portal,
  id,
  onClose,
}: {
  portal: Portal;
  id: string | null;
  onClose: () => void;
}) {
  const q = useInboxRequest(id);
  const meta = useHelpMeta().data;
  const actions = useHelpActions();
  const [reply, setReply] = useState("");
  const [replyStatus, setReplyStatus] = useState<SupportStatus>("waiting");
  const [files, setFiles] = useState<File[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"reply" | "note" | "status" | null>(null);
  const d = q.data;

  function reset() {
    setReply("");
    setNote("");
    setFiles([]);
    setReplyStatus("waiting");
  }
  async function run(kind: "reply" | "note" | "status", fn: () => Promise<unknown>, done: string) {
    setBusy(kind);
    try {
      await fn();
      toast.success(done);
    } catch (e) {
      toast.error(errorMessage(e, "That didn't work. Please try again."));
    } finally {
      setBusy(null);
    }
  }

  const reference = d?.requester.reference;
  return (
    <Sheet
      open={Boolean(id)}
      onOpenChange={(open) => {
        if (!open) {
          reset();
          onClose();
        }
      }}
    >
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-background p-0 sm:max-w-xl">
        {q.error ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Support request</SheetTitle>
            <ErrorState title="We couldn't load this request" onRetry={q.refetch} />
          </div>
        ) : !d || !id ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading support request</SheetTitle>
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-40" />
          </div>
        ) : (
          <>
            <div className="border-b border-border px-5 py-4">
              <SheetTitle className="pr-8 text-base">{d.request.subject}</SheetTitle>
              <SheetDescription className="mt-1 text-xs">
                <span className="font-mono">{d.request.id}</span> · {d.request.categoryLabel} · sent{" "}
                {supportDate(d.request.createdAt)}
              </SheetDescription>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <ToneBadge tone={STATUS_TONE[d.request.status]} label={d.request.statusLabel} />
                <ToneBadge
                  tone={PRIORITY_TONE[d.request.priority]}
                  label={`${d.request.priorityLabel} priority`}
                />
              </div>
              <p className="mt-3 text-sm">
                <span className="font-medium">{d.requester.name}</span>{" "}
                <span className="text-muted-foreground">
                  · {d.requester.portalLabel} · {d.requester.email}
                </span>
                {reference ? (
                  <>
                    {" · "}
                    {portal === "admin" && reference.type === "student" ? (
                      <Link
                        to="/admin/students/$id"
                        params={{ id: reference.id }}
                        className="text-primary hover:underline"
                      >
                        {reference.id}
                      </Link>
                    ) : portal === "admin" && reference.type === "affiliate" ? (
                      <Link
                        to="/admin/affiliates/$id"
                        params={{ id: reference.id }}
                        className="text-primary hover:underline"
                      >
                        {reference.id}
                      </Link>
                    ) : portal === "sa" && reference.type === "student" ? (
                      <Link
                        to="/students/$id"
                        params={{ id: reference.id }}
                        className="text-primary hover:underline"
                      >
                        {reference.id}
                      </Link>
                    ) : (
                      <span className="font-mono text-xs">{reference.id}</span>
                    )}
                  </>
                ) : null}
              </p>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <RequestThread thread={d.thread} />
            </div>
            {d.canReply ? (
              <div className="max-h-[55%] space-y-4 overflow-y-auto border-t border-border px-5 py-4">
                <div className="space-y-2">
                  <label htmlFor="inbox-reply" className="text-xs font-medium">
                    Reply to {d.requester.name.split(" ")[0]} (they'll see it as “TST Support”)
                  </label>
                  <Textarea
                    id="inbox-reply"
                    rows={3}
                    maxLength={4000}
                    value={reply}
                    disabled={busy !== null}
                    onChange={(e) => setReply(e.target.value)}
                  />
                  {meta ? (
                    <AttachmentPicker
                      id="inbox-reply-files"
                      files={files}
                      onChange={setFiles}
                      rules={meta.attachments}
                      disabled={busy !== null}
                    />
                  ) : null}
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <span className="text-xs text-muted-foreground">Then set status to</span>
                    <Select
                      value={replyStatus}
                      onValueChange={(v) => setReplyStatus(v as SupportStatus)}
                    >
                      <SelectTrigger
                        className="h-9 w-[170px] text-xs"
                        aria-label="Status after replying"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {d.statuses.map((s) => (
                          <SelectItem key={s.value} value={s.value}>
                            {s.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      disabled={busy !== null}
                      onClick={() =>
                        reply.trim().length < 2
                          ? toast.error("Write a reply first.")
                          : void run(
                              "reply",
                              async () => {
                                const { failedFiles } = await actions.reply(
                                  id,
                                  reply.trim(),
                                  replyStatus,
                                  files,
                                );
                                setReply("");
                                setFiles([]);
                                if (failedFiles.length)
                                  toast.error(`Couldn't attach: ${failedFiles.join(", ")}`);
                              },
                              "Reply sent.",
                            )
                      }
                    >
                      {busy === "reply" ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Send className="size-4" />
                      )}
                      Send reply
                    </Button>
                  </div>
                </div>
                <div className="space-y-2 rounded-lg border border-warning/30 bg-warning-soft/30 p-3">
                  <label
                    htmlFor="inbox-note"
                    className="flex items-center gap-1.5 text-xs font-medium"
                  >
                    <Lock className="size-3.5" aria-hidden="true" />
                    Internal note — only staff see this
                  </label>
                  <Textarea
                    id="inbox-note"
                    rows={2}
                    maxLength={2000}
                    value={note}
                    disabled={busy !== null}
                    onChange={(e) => setNote(e.target.value)}
                  />
                  <div className="flex justify-end">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy !== null}
                      onClick={() =>
                        note.trim().length < 2
                          ? toast.error("Write a note first.")
                          : void run(
                              "note",
                              async () => {
                                await actions.note(id, note.trim());
                                setNote("");
                              },
                              "Internal note added.",
                            )
                      }
                    >
                      {busy === "note" ? <Loader2 className="size-4 animate-spin" /> : null}
                      Add internal note
                    </Button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">
                    Change status without replying
                  </span>
                  <Select
                    value={d.request.status}
                    disabled={busy !== null}
                    onValueChange={(v) =>
                      void run(
                        "status",
                        () => actions.setStatus(id, v as SupportStatus),
                        "Status updated.",
                      )
                    }
                  >
                    <SelectTrigger className="h-9 w-[170px] text-xs" aria-label="Request status">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {d.statuses.map((s) => (
                        <SelectItem key={s.value} value={s.value}>
                          {s.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ) : (
              <p className="border-t border-border px-5 py-4 text-xs text-muted-foreground">
                You can read support requests but not reply — that needs the Support “edit”
                permission.
              </p>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
