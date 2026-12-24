import { useEffect, useRef, useState, type DragEvent } from "react";
import {
  CheckCircle2,
  File as FileIcon,
  FileImage,
  FileSpreadsheet,
  FileText,
  Loader2,
  Paperclip,
  Send,
  UploadCloud,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import {
  attachmentProblem,
  type HelpMeta,
  type SupportPriority,
  type SupportRequestSummary,
} from "@/api/help";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useHelpSuggestions } from "@/hooks/useAdminHelp";
import { useHelpActions, useHelpMeta } from "@/hooks/useHelp";
import { cn } from "@/lib/utils";
import { FormField } from "../common/FormBits";
import { focusById, inputA11y } from "../common/formUtils";
import { SelectControl } from "../settings/SettingsBits";
import { ArticleRow } from "./HelpBits";
import { fileExt, fileSize } from "./helpMeta";

type Errors = Record<string, string | undefined>;

const FIELD_ORDER = ["subject", "category", "message", "attachments"];
const MESSAGE_MAX = 2000;

function AttachmentIcon({ name }: { name: string }) {
  const ext = fileExt(name);
  const Icon = ["png", "jpg", "jpeg", "webp"].includes(ext)
    ? FileImage
    : ["csv", "xlsx"].includes(ext)
      ? FileSpreadsheet
      : ext === "pdf" || ext === "txt" || ext === "docx"
        ? FileText
        : FileIcon;
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
      <Icon className="size-4" />
    </span>
  );
}

/** Drag-and-drop attachments; the files are uploaded right after the request is sent. */
function Attachments({
  files,
  rules,
  onAdd,
  onRemove,
  error,
}: {
  files: File[];
  rules: HelpMeta["attachments"];
  onAdd: (files: File[]) => void;
  onRemove: (file: File) => void;
  error: string | undefined;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const full = files.length >= rules.maxFiles;

  function drop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    if (!full) onAdd(Array.from(e.dataTransfer.files));
  }

  return (
    <div className="space-y-2">
      <p id="support-attachments-label" className="text-xs font-medium">
        Attachments <span className="font-normal text-muted-foreground">(optional)</span>
      </p>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!full) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={cn(
          "flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors",
          over ? "border-primary bg-primary-soft/50" : "border-border bg-surface/40",
          error && "border-destructive/60",
          full && "opacity-60",
        )}
      >
        <span className="grid size-10 place-items-center rounded-full bg-card text-primary shadow-card">
          <UploadCloud className="size-5" />
        </span>
        <p className="text-sm">
          {full ? (
            "You've added the maximum number of files."
          ) : (
            <>
              Drag files here or{" "}
              <button
                id="support-attachments"
                type="button"
                onClick={() => input.current?.click()}
                className="rounded-sm font-medium text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                aria-describedby="support-attachments-hint"
              >
                browse
              </button>
            </>
          )}
        </p>
        <p id="support-attachments-hint" className="text-xs text-muted-foreground">
          Screenshots, PDFs, CSV, Excel, Word or text · up to {rules.maxFiles} files,{" "}
          {fileSize(rules.maxBytes)} each
        </p>
        <input
          ref={input}
          type="file"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-labelledby="support-attachments-label"
          accept={rules.extensions.map((e) => `.${e}`).join(",")}
          onChange={(e) => {
            onAdd(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
      </div>
      {error ? (
        <p
          id="support-attachments-error"
          role="alert"
          className="text-xs font-medium text-destructive"
        >
          {error}
        </p>
      ) : null}
      {files.length ? (
        <ul className="space-y-2" aria-label="Files to attach">
          {files.map((f) => (
            <li
              key={`${f.name}-${f.size}`}
              className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2"
            >
              <AttachmentIcon name={f.name} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{f.name}</p>
                <p className="text-xs text-muted-foreground">{fileSize(f.size)}</p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8 shrink-0"
                aria-label={`Remove ${f.name}`}
                onClick={() => onRemove(f)}
              >
                <X className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Success({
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
      <h3 className="mt-4 text-lg font-semibold">Request sent</h3>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">
        We've received <span className="font-mono font-medium text-foreground">{request.id}</span>.
        Replies appear on the request below and in your notifications.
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
          <dt className="text-xs text-muted-foreground">Priority</dt>
          <dd className="font-medium">{request.priorityLabel}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Category</dt>
          <dd className="font-medium">{request.categoryLabel}</dd>
        </div>
      </dl>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <Button variant="outline" onClick={() => focusById("support-requests")}>
          View your requests
        </Button>
        <Button onClick={onAnother}>Send another request</Button>
      </div>
    </div>
  );
}

export function SupportForm({
  initialSubject = "",
  initialCategory = "",
  aboutTitle,
}: {
  initialSubject?: string;
  initialCategory?: string;
  aboutTitle?: string | undefined;
}) {
  const meta = useHelpMeta();
  const actions = useHelpActions();
  const [subject, setSubject] = useState(initialSubject);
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

  // Suggest guides that might answer the question while the subject is typed.
  const [debounced, setDebounced] = useState(subject);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(subject), 400);
    return () => clearTimeout(t);
  }, [subject]);
  const suggestions = useHelpSuggestions(debounced);

  const m = meta.data;
  if (meta.error)
    return (
      <p className="p-5 text-sm text-destructive">
        Support isn't available right now. Try again shortly.
      </p>
    );
  if (!m)
    return (
      <div className="space-y-4 p-5" aria-busy="true">
        <Skeleton className="h-10" />
        <Skeleton className="h-36" />
      </div>
    );

  function addFiles(list: File[]) {
    if (!m) return;
    const problems: string[] = [];
    let next = [...files];
    for (const f of list) {
      const problem = attachmentProblem(f, m.attachments);
      if (problem) problems.push(`${f.name}: ${problem}`);
      else if (next.some((u) => u.name === f.name && u.size === f.size))
        problems.push(`${f.name} is already attached.`);
      else if (next.length >= m.attachments.maxFiles)
        problems.push(`Only ${m.attachments.maxFiles} files can be attached.`);
      else next = [...next, f];
    }
    setFiles(next);
    setErrors((e) => ({ ...e, attachments: problems[0] }));
  }

  function validate(): Errors {
    const found: Errors = {};
    const s = subject.trim();
    const msg = message.trim();
    if (s.length < 5) found["subject"] = "Add a short subject (at least 5 characters).";
    else if (s.length > 120) found["subject"] = "Keep the subject under 120 characters.";
    if (!category) found["category"] = "Choose a category.";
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
        {
          subject: subject.trim(),
          category,
          priority,
          message: aboutTitle
            ? `${message.trim()}\n\nAbout the guide: ${aboutTitle}`
            : message.trim(),
        },
        files,
      );
      setSent(result);
      toast.success(`Request ${result.request.id} sent`);
    } catch (error) {
      if (error instanceof ApiError && error.firstField) {
        const [field, text] = error.firstField;
        setErrors({ [field]: text });
        focusById(`support-${field}`);
      } else
        toast.error(
          error instanceof ApiError ? error.message : "Couldn't send your request. Try again.",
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
    return <Success request={sent.request} failedFiles={sent.failedFiles} onAnother={reset} />;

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
      {aboutTitle ? (
        <p className="flex items-center gap-2 rounded-lg border border-border bg-surface/60 px-3 py-2 text-xs text-muted-foreground">
          <Paperclip className="size-3.5 shrink-0" />
          <span>
            We'll include the guide{" "}
            <span className="font-medium text-foreground">“{aboutTitle}”</span> with your request.
          </span>
        </p>
      ) : null}

      <FormField id="support-subject" label="Subject" required error={errors["subject"]}>
        <Input
          {...inputA11y("support-subject", errors["subject"])}
          value={subject}
          maxLength={120}
          placeholder="e.g. Refund above my limit"
          onChange={(e) => {
            setSubject(e.target.value);
            setErrors((x) => ({ ...x, subject: undefined }));
          }}
        />
      </FormField>

      {suggestions.length ? (
        <div className="rounded-lg border border-info/20 bg-info-soft/40 p-2" aria-live="polite">
          <p className="px-3 pt-1 text-xs font-medium text-info">These guides might answer it</p>
          {suggestions.map((a) => (
            <ArticleRow key={a.id} article={a} compact />
          ))}
        </div>
      ) : null}

      <FormField id="support-category" label="Category" required error={errors["category"]}>
        <SelectControl
          id="support-category"
          value={category}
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
          Priority
        </p>
        <div
          id="support-priority"
          role="radiogroup"
          aria-labelledby="support-priority-label"
          className="grid grid-cols-2 gap-2 lg:grid-cols-4"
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
                    className={cn(
                      "size-2 rounded-full",
                      p.value === "low"
                        ? "bg-muted-foreground/50"
                        : p.value === "normal"
                          ? "bg-info"
                          : p.value === "high"
                            ? "bg-warning"
                            : "bg-destructive",
                    )}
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
            <span>Include IDs (order, payout, student) and what you expected to happen.</span>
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
          placeholder="Describe the problem or question…"
          onChange={(e) => {
            setMessage(e.target.value);
            setErrors((x) => ({ ...x, message: undefined }));
          }}
        />
      </FormField>

      <Attachments
        files={files}
        rules={m.attachments}
        onAdd={addFiles}
        onRemove={(file) => {
          setFiles((list) => list.filter((x) => x !== file));
          setErrors((e) => ({ ...e, attachments: undefined }));
        }}
        error={errors["attachments"]}
      />

      <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">Requests from Admins go to the Super Admin.</p>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={reset} disabled={busy}>
            Clear
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            {busy ? "Sending…" : "Send request"}
          </Button>
        </div>
      </div>
    </form>
  );
}
