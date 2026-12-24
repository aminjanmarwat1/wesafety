import { useState, type ReactNode } from "react";
import {
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquareText,
  Paperclip,
  Phone,
  Send,
} from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import type { SupportPriority, SupportRequestSummary } from "@/api/help";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, ErrorState } from "@/components/common/states";
import { useHelpActions, useHelpMeta, useMyRequests } from "@/hooks/useHelp";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../admin/affiliates/AffiliateBits";
import { FormField } from "../admin/common/FormBits";
import { focusById, inputA11y } from "../admin/common/formUtils";
import { SelectControl } from "../admin/settings/SettingsBits";
import { AttachmentPicker } from "./AttachmentPicker";
import { RequestDrawer } from "./RequestDrawer";
import { STATUS_TONE, supportDate } from "./supportMeta";

type Errors = Record<string, string | undefined>;

const FIELD_ORDER = ["subject", "category", "priority", "message"];
const MESSAGE_MAX = 2000;
const PRIORITY_DOT: Record<SupportPriority, string> = {
  low: "bg-muted-foreground/50",
  normal: "bg-info",
  high: "bg-warning",
  urgent: "bg-destructive",
};

function Card({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border bg-card shadow-card" aria-label={title}>
      <div className="border-b border-border px-5 py-4">
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

function Submitted({
  request,
  failedFiles,
  onAnother,
}: {
  request: SupportRequestSummary;
  failedFiles: string[];
  onAnother: () => void;
}) {
  return (
    <div className="flex flex-col items-center px-5 py-10 text-center" role="status">
      <span className="grid size-14 place-items-center rounded-full bg-success-soft text-success">
        <CheckCircle2 className="size-7" />
      </span>
      <h3 className="mt-4 text-lg font-semibold">Support request submitted.</h3>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">
        Your reference is{" "}
        <span className="font-mono font-medium text-foreground">{request.id}</span>. Replies appear
        on the request and in your notifications.
      </p>
      {failedFiles.length ? (
        <p className="mt-2 max-w-sm text-xs text-destructive">
          These files couldn't be attached: {failedFiles.join(", ")}. Add them in a follow-up
          message.
        </p>
      ) : null}
      <dl className="mt-5 grid w-full max-w-sm grid-cols-2 gap-3 rounded-xl border border-border bg-surface/60 p-4 text-left text-sm">
        <div className="col-span-2">
          <dt className="text-xs text-muted-foreground">Subject</dt>
          <dd className="truncate font-medium">{request.subject}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Category</dt>
          <dd className="font-medium">{request.categoryLabel}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Priority</dt>
          <dd className="font-medium">{request.priorityLabel}</dd>
        </div>
      </dl>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <Button variant="outline" onClick={() => focusById("support-requests")}>
          View your requests
        </Button>
        <Button onClick={onAnother}>Submit another request</Button>
      </div>
    </div>
  );
}

function SupportForm({
  initialCategory,
  subjectPlaceholder,
  messageHint,
}: {
  initialCategory: string;
  subjectPlaceholder: string;
  messageHint: string;
}) {
  const meta = useHelpMeta();
  const actions = useHelpActions();
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState(initialCategory);
  const [priority, setPriority] = useState<SupportPriority>("normal");
  const [message, setMessage] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{
    request: SupportRequestSummary;
    failedFiles: string[];
  } | null>(null);

  const m = meta.data;
  if (meta.error)
    return (
      <div className="py-8">
        <ErrorState title="Support isn't available right now" onRetry={meta.refetch} />
      </div>
    );
  if (!m)
    return (
      <div className="space-y-4 p-5" aria-busy="true">
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
        <Skeleton className="h-36" />
      </div>
    );

  function validate(): Errors {
    const found: Errors = {};
    const s = subject.trim();
    const msg = message.trim();
    if (s.length < 5) found["subject"] = "Add a short subject (at least 5 characters).";
    else if (s.length > 120) found["subject"] = "Keep the subject under 120 characters.";
    if (!m?.categories.some((c) => c.value === category)) found["category"] = "Choose a category.";
    if (msg.length < 20) found["message"] = "Tell us a bit more — at least 20 characters.";
    else if (msg.length > MESSAGE_MAX)
      found["message"] = "Keep the message under 2,000 characters.";
    return found;
  }

  async function submit() {
    const found = validate();
    setErrors(found);
    const first = FIELD_ORDER.find((k) => found[k]);
    if (first) return focusById(`support-${first}`);
    setBusy(true);
    try {
      const result = await actions.create(
        { subject: subject.trim(), category, priority, message: message.trim() },
        files,
      );
      setSent(result);
      toast.success("Support request submitted.", { description: result.request.id });
    } catch (error) {
      if (error instanceof ApiError && error.firstField) {
        const [field, text] = error.firstField;
        setErrors({ [field]: text });
        focusById(`support-${field}`);
      } else
        toast.error(
          error instanceof ApiError ? error.message : "Couldn't submit your request. Try again.",
        );
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setSubject("");
    setCategory("");
    setPriority("normal");
    setMessage("");
    setFiles([]);
    setErrors({});
    setSent(null);
  }

  if (sent)
    return <Submitted request={sent.request} failedFiles={sent.failedFiles} onAnother={reset} />;

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="space-y-5 p-5"
      aria-label="Support request"
    >
      <FormField id="support-subject" label="Subject" required error={errors["subject"]}>
        <Input
          {...inputA11y("support-subject", errors["subject"])}
          value={subject}
          maxLength={120}
          placeholder={subjectPlaceholder}
          onChange={(e) => {
            setSubject(e.target.value);
            setErrors((x) => ({ ...x, subject: undefined }));
          }}
        />
      </FormField>

      <FormField id="support-category" label="Category" required error={errors["category"]}>
        <SelectControl
          id="support-category"
          value={m.categories.some((c) => c.value === category) ? category : ""}
          error={errors["category"]}
          placeholder="Choose a category"
          options={m.categories}
          onChange={(v) => {
            setCategory(v);
            setErrors((x) => ({ ...x, category: undefined }));
          }}
        />
      </FormField>

      <div className="space-y-1.5">
        <p id="support-priority-label" className="text-xs font-medium">
          Priority <span className="text-destructive">*</span>
        </p>
        <div
          id="support-priority"
          role="radiogroup"
          aria-labelledby="support-priority-label"
          tabIndex={-1}
          className="grid grid-cols-2 gap-2 outline-none lg:grid-cols-4"
        >
          {m.priorities.map((p) => {
            const active = priority === p.value;
            return (
              <button
                key={p.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setPriority(p.value)}
                className={cn(
                  "rounded-lg border px-3 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? p.value === "urgent"
                      ? "border-destructive/40 bg-destructive-soft"
                      : "border-primary/40 bg-primary-soft"
                    : "border-border hover:bg-surface",
                )}
              >
                <span
                  className={cn(
                    "flex items-center gap-1.5 text-sm font-medium",
                    active && p.value === "urgent" && "text-destructive",
                  )}
                >
                  <span
                    className={cn("size-2 rounded-full", PRIORITY_DOT[p.value])}
                    aria-hidden="true"
                  />
                  {p.label}
                </span>
                <span className="block text-[11px] text-muted-foreground">{p.description}</span>
              </button>
            );
          })}
        </div>
      </div>

      <FormField
        id="support-message"
        label="Message"
        required
        error={errors["message"]}
        hint={
          <span className="flex justify-between gap-3">
            <span>{messageHint}</span>
            <span
              className={cn("tabular shrink-0", message.length > MESSAGE_MAX && "text-destructive")}
            >
              {message.length.toLocaleString("en-US")}/{MESSAGE_MAX.toLocaleString("en-US")}
            </span>
          </span>
        }
      >
        <Textarea
          {...inputA11y("support-message", errors["message"])}
          className={cn("min-h-36", errors["message"] && "border-destructive")}
          value={message}
          placeholder="Describe your question or problem…"
          onChange={(e) => {
            setMessage(e.target.value);
            setErrors((x) => ({ ...x, message: undefined }));
          }}
        />
      </FormField>

      <div className="space-y-1.5">
        <p className="text-xs font-medium">
          Attachments <span className="font-normal text-muted-foreground">(optional)</span>
        </p>
        <AttachmentPicker
          id="support-attachments"
          files={files}
          onChange={setFiles}
          rules={m.attachments}
          disabled={busy}
        />
      </div>

      <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={reset} disabled={busy}>
          Clear
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
          {busy ? "Sending…" : "Submit Request"}
        </Button>
      </div>
    </form>
  );
}

function Requests({
  openId,
  onOpen,
}: {
  openId: string | null;
  onOpen: (id: string | null) => void;
}) {
  const q = useMyRequests();
  const items = q.data?.items ?? [];
  return (
    <section
      id="support-requests"
      tabIndex={-1}
      aria-labelledby="support-requests-title"
      className="scroll-mt-24 rounded-xl border border-border bg-card shadow-card outline-none"
    >
      <div className="border-b border-border px-5 py-4">
        <h2 id="support-requests-title" className="text-sm font-semibold">
          Your requests
        </h2>
        <p className="text-xs text-muted-foreground">
          Requests you've sent and the latest reply. Open one to follow the conversation.
        </p>
      </div>
      {q.error ? (
        <div className="py-8">
          <ErrorState onRetry={q.refetch} />
        </div>
      ) : q.loading ? (
        <div className="space-y-3 p-5" aria-busy="true">
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </div>
      ) : items.length === 0 ? (
        <div className="py-6">
          <EmptyState
            icon={<MessageSquareText className="size-5 text-muted-foreground" />}
            title="No requests yet"
            description="Requests you send will appear here."
          />
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => onOpen(t.id)}
                className="w-full px-5 py-4 text-left outline-none hover:bg-surface/60 focus-visible:bg-surface"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{t.subject}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <span className="font-mono">{t.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>{t.categoryLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        <span
                          className={cn("size-1.5 rounded-full", PRIORITY_DOT[t.priority])}
                          aria-hidden="true"
                        />
                        {t.priorityLabel} priority
                      </span>
                      {t.attachments ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-0.5">
                            <Paperclip className="size-3" />
                            {t.attachments}
                          </span>
                        </>
                      ) : null}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 sm:flex-col sm:items-end">
                    <ToneBadge tone={STATUS_TONE[t.status]} label={t.statusLabel} />
                    <span className="text-[11px] text-muted-foreground">
                      Updated {supportDate(t.updatedAt)}
                    </span>
                  </div>
                </div>
                {t.lastReply ? (
                  <p className="mt-2 line-clamp-2 rounded-lg border-l-2 border-primary/40 bg-surface/70 px-3 py-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">TST Support: </span>
                    {t.lastReply}
                  </p>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}
      <RequestDrawer id={openId} onClose={() => onOpen(null)} />
    </section>
  );
}

/**
 * Contact Support for partners (affiliates and sales agents): a real support request with files,
 * your own requests and their replies, and the contact channels configured on the server.
 */
export function PartnerContactView({
  topic,
  description,
  subjectPlaceholder,
  messageHint,
  openId,
  onOpen,
}: {
  topic: string | null;
  description: string;
  subjectPlaceholder: string;
  messageHint: string;
  openId: string | null;
  onOpen: (id: string | null) => void;
}) {
  const contact = useHelpMeta().data?.contact ?? null;
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-5">
        <Card title="Contact Support" description={description}>
          <SupportForm
            key={topic ?? "blank"}
            initialCategory={topic ?? ""}
            subjectPlaceholder={subjectPlaceholder}
            messageHint={messageHint}
          />
        </Card>
        <Requests openId={openId} onOpen={onOpen} />
      </div>
      <aside className="space-y-5">
        <section
          aria-label="How support works"
          className="rounded-xl border border-border bg-card p-5 shadow-card"
        >
          <h2 className="text-sm font-semibold">How support works</h2>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            TST Support replies on your request — you'll get a notification. Add a message to a
            request at any time; replying to a resolved request reopens it.
          </p>
        </section>
        {contact ? (
          <section
            aria-label="Other ways to reach us"
            className="rounded-xl border border-border bg-card p-5 shadow-card"
          >
            <h2 className="text-sm font-semibold">Other ways to reach us</h2>
            <ul className="mt-3 space-y-3 text-sm">
              {contact.email ? (
                <li className="flex items-start gap-3">
                  <Mail className="mt-0.5 size-4 shrink-0 text-primary" />
                  <a href={`mailto:${contact.email}`} className="font-medium hover:underline">
                    {contact.email}
                  </a>
                </li>
              ) : null}
              {contact.phone ? (
                <li className="flex items-start gap-3">
                  <Phone className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span className="font-medium">{contact.phone}</span>
                </li>
              ) : null}
              {contact.whatsapp ? (
                <li className="flex items-start gap-3">
                  <MessageCircle className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span className="font-medium">WhatsApp {contact.whatsapp}</span>
                </li>
              ) : null}
              {contact.hours ? (
                <li className="flex items-start gap-3">
                  <Clock className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span className="font-medium">{contact.hours}</span>
                </li>
              ) : null}
            </ul>
          </section>
        ) : null}
      </aside>
    </div>
  );
}
