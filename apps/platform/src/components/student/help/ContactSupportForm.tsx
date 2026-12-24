import { useState, type FormEvent } from "react";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import type { SupportPriority } from "@/api/help";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useHelpActions, useHelpMeta } from "@/hooks/useHelp";
import { cn } from "@/lib/utils";
import { FormField } from "../../admin/common/FormBits";
import { focusById, inputA11y } from "../../admin/common/formUtils";
import { AttachmentPicker } from "../../support/AttachmentPicker";

interface Form {
  subject: string;
  category: string;
  priority: SupportPriority;
  message: string;
}
type Errors = Partial<Record<keyof Form | "attachments", string>>;

const ORDER: (keyof Form)[] = ["subject", "category", "priority", "message"];
const fid = (k: keyof Form) => `ticket-${k}`;

function validate(f: Form): Errors {
  const e: Errors = {};
  const subject = f.subject.trim();
  const message = f.message.trim();
  if (!subject) e.subject = "Add a subject.";
  else if (subject.length < 5) e.subject = "Make the subject a little longer (5+ characters).";
  else if (subject.length > 120) e.subject = "Keep the subject under 120 characters.";
  if (!f.category) e.category = "Choose a category.";
  if (!message) e.message = "Tell us what you need help with.";
  else if (message.length < 20) e.message = "Add a bit more detail (20+ characters).";
  else if (message.length > 2000) e.message = "Keep your message under 2,000 characters.";
  return e;
}

/** A real support request to TST Support (plus files). Replies arrive on the request. */
export function ContactSupportForm({
  defaultCategory,
  defaultSubject,
  onSent,
}: {
  defaultCategory: string;
  defaultSubject: string;
  onSent?: (id: string) => void;
}) {
  const meta = useHelpMeta();
  const actions = useHelpActions();
  const empty = (): Form => ({
    subject: defaultSubject,
    category: defaultCategory,
    priority: "normal",
    message: "",
  });
  const [form, setForm] = useState<Form>(empty);
  const [files, setFiles] = useState<File[]>([]);
  const [errors, setErrors] = useState<Errors>({});
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  // Browsing a topic pre-selects a matching category, unless the learner already chose one.
  const [topic, setTopic] = useState(defaultCategory);
  if (defaultCategory !== topic) {
    setTopic(defaultCategory);
    if (!form.category && defaultCategory) setForm((f) => ({ ...f, category: defaultCategory }));
  }

  const m = meta.data;
  if (!m)
    return meta.error ? (
      <p className="text-sm text-destructive">
        Support isn't available right now. Please try again shortly.
      </p>
    ) : (
      <div className="space-y-3" aria-busy="true">
        <Skeleton className="h-10" />
        <Skeleton className="h-32" />
      </div>
    );
  const categoryOk = m.categories.some((c) => c.value === form.category);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    const next = { ...form, [k]: v };
    setForm(next);
    if (tried) setErrors(validate(next));
  };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    const found = validate({ ...form, category: categoryOk ? form.category : "" });
    setErrors(found);
    const first = ORDER.find((k) => found[k]);
    if (first) {
      focusById(fid(first));
      return;
    }
    setBusy(true);
    try {
      const { request, failedFiles } = await actions.create(
        {
          subject: form.subject.trim(),
          category: form.category,
          priority: form.priority,
          message: form.message.trim(),
        },
        files,
      );
      toast.success(`Request ${request.id} sent`, {
        description: failedFiles.length
          ? `These files couldn't be attached: ${failedFiles.join(", ")}`
          : "TST Support will reply on the request — you'll get a notification.",
      });
      setForm({ subject: "", category: "", priority: "normal", message: "" });
      setFiles([]);
      setErrors({});
      setTried(false);
      onSent?.(request.id);
    } catch (err) {
      if (err instanceof ApiError && err.firstField) {
        const [field, text] = err.firstField;
        setErrors({ [field]: text });
      } else toast.error(err instanceof ApiError ? err.message : "We couldn't send your request.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} noValidate className="space-y-4">
      <FormField id={fid("subject")} label="Subject" required error={errors.subject}>
        <Input
          {...inputA11y(fid("subject"), errors.subject)}
          value={form.subject}
          maxLength={120}
          placeholder="e.g. I can't start my course"
          onChange={(e) => set("subject", e.target.value)}
        />
      </FormField>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id={fid("category")} label="Category" required error={errors.category}>
          <Select value={categoryOk ? form.category : ""} onValueChange={(v) => set("category", v)}>
            <SelectTrigger
              id={fid("category")}
              aria-invalid={Boolean(errors.category)}
              aria-describedby={errors.category ? `${fid("category")}-error` : undefined}
              className={cn("h-10", errors.category && "border-destructive")}
            >
              <SelectValue placeholder="Choose a category" />
            </SelectTrigger>
            <SelectContent>
              {m.categories.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField
          id={fid("priority")}
          label="Priority"
          required
          error={errors.priority}
          hint={m.priorities.find((p) => p.value === form.priority)?.description}
        >
          <Select
            value={form.priority}
            onValueChange={(v) => set("priority", v as SupportPriority)}
          >
            <SelectTrigger id={fid("priority")} className="h-10">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {m.priorities.map((p) => (
                <SelectItem key={p.value} value={p.value}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      </div>

      <FormField
        id={fid("message")}
        label="Message"
        required
        error={errors.message}
        hint={`${form.message.trim().length.toLocaleString()}/2,000 · Include course, order or certificate numbers if you have them.`}
      >
        <Textarea
          id={fid("message")}
          aria-invalid={Boolean(errors.message)}
          aria-describedby={errors.message ? `${fid("message")}-error` : undefined}
          rows={6}
          maxLength={2000}
          value={form.message}
          placeholder="Tell us what happened and what you've tried."
          onChange={(e) => set("message", e.target.value)}
          className={cn("resize-y", errors.message && "border-destructive")}
        />
      </FormField>

      <div className="space-y-1.5">
        <p className="text-xs font-medium">
          Attachments <span className="font-normal text-muted-foreground">(optional)</span>
        </p>
        <AttachmentPicker
          id="ticket-attach"
          files={files}
          onChange={setFiles}
          rules={m.attachments}
          disabled={busy}
        />
      </div>

      <div className="flex justify-end pt-1">
        <Button type="submit" disabled={busy} className="w-full sm:w-auto">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
          {busy ? "Sending..." : "Submit Request"}
        </Button>
      </div>
    </form>
  );
}
