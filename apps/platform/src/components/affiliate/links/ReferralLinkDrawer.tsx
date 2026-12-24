import { useState } from "react";
import { CheckCircle2, Copy, Link2, Loader2 } from "lucide-react";
import { toast } from "sonner";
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
import { referralUrl } from "@/api/affiliates";
import type { ApiAffiliateLink, ApiLinkLanding } from "@/api/affiliate-links";
import { apiFieldErrors, apiErrorMessage, useAffiliateMutations, useLinks } from "@/hooks/useAffiliates";
import { cn } from "@/lib/utils";
import { FormField } from "../../admin/common/FormBits";
import { focusById, inputA11y } from "../../admin/common/formUtils";
import { copyLink } from "../dashboard/affiliateMeta";

type Errors = Record<string, string | undefined>;
const NO_COURSE = "__none";

interface FormState {
  name: string;
  courseId: number | null;
  code: string;
  landing: ApiLinkLanding;
}

const LANDING_HELP: Record<ApiLinkLanding, string> = {
  register: "New learners create their account",
  login: "Existing learners sign in",
};

/** The URL a link will have, for the preview (the server makes the real one). */
function previewPath(form: FormState, courseCode: string | null) {
  const base = form.landing === "login" ? "/student/login" : "/student/register";
  const code = form.code.trim().toUpperCase() || "AFF-XXXXXX";
  return `${base}?ref=${encodeURIComponent(code)}${courseCode ? `&course=${encodeURIComponent(courseCode)}` : ""}`;
}

function LinkForm({
  editing,
  affiliateId,
  onDone,
}: {
  editing: ApiAffiliateLink | null;
  affiliateId: string | undefined;
  onDone: (link: ApiAffiliateLink) => void;
}) {
  const { createLink, updateLink } = useAffiliateMutations();
  const options = useLinks(affiliateId ? { affiliate: affiliateId } : {}).data;
  const courses = options?.courses ?? [];
  const landings = options?.landings ?? [
    { value: "register" as const, label: "Learner sign-up page", path: "/student/register" },
    { value: "login" as const, label: "Learner sign-in page", path: "/student/login" },
  ];
  const [form, setForm] = useState<FormState>(
    editing
      ? { name: editing.name, courseId: editing.course?.id ?? null, code: editing.code, landing: editing.landing }
      : { name: "", courseId: null, code: "", landing: "register" },
  );
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const course = courses.find((c) => c.id === form.courseId) ?? (editing?.course && editing.course.id === form.courseId ? editing.course : null);
  const url = referralUrl(previewPath(form, course?.code ?? null));

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key === "courseId" ? "courseId" : key]: undefined }));
  }

  async function submit() {
    const next: Errors = {};
    if (form.name.trim().length < 3) next["name"] = "Give the link a name of at least 3 characters.";
    if (!editing && form.code && !/^[A-Z0-9][A-Z0-9-]{3,23}$/.test(form.code.trim().toUpperCase()))
      next["code"] = "Use 4–24 letters, numbers or dashes.";
    if (Object.keys(next).length) {
      setErrors(next);
      focusById(`link-${Object.keys(next)[0]}`);
      return;
    }
    setBusy(true);
    try {
      const body = { name: form.name.trim(), courseId: form.courseId, landing: form.landing };
      const link = editing
        ? await updateLink(editing.code, body)
        : await createLink({
            ...body,
            ...(form.code.trim() ? { code: form.code.trim().toUpperCase() } : {}),
            ...(affiliateId ? { affiliateId } : {}),
          });
      toast.success(editing ? `“${link.name}” updated.` : `“${link.name}” created.`);
      onDone(link);
    } catch (error) {
      const fields = apiFieldErrors(error);
      if (Object.keys(fields).length) {
        setErrors(fields);
        focusById(`link-${Object.keys(fields)[0]}`);
      } else toast.error(apiErrorMessage(error, "Couldn't save the link."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
        <FormField id="link-name" label="Link name" required error={errors["name"]} hint="Only you see this, e.g. “Instagram story – October”.">
          <Input {...inputA11y("link-name", errors["name"])} value={form.name} maxLength={120} onChange={(e) => set("name", e.target.value)} />
        </FormField>

        <FormField id="link-courseId" label="Course" error={errors["courseId"]} hint="Optional — leave empty to promote TST in general.">
          <Select value={form.courseId === null ? NO_COURSE : String(form.courseId)} onValueChange={(v) => v && set("courseId", v === NO_COURSE ? null : Number(v))}>
            <SelectTrigger
              id="link-courseId"
              aria-invalid={Boolean(errors["courseId"])}
              className={cn("h-10", errors["courseId"] && "border-destructive")}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_COURSE}>No specific course</SelectItem>
              {editing?.course && !courses.some((c) => c.id === editing.course!.id) ? (
                <SelectItem value={String(editing.course.id)}>{editing.course.title}</SelectItem>
              ) : null}
              {courses.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>
                  {c.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>

        <FormField
          id="link-code"
          label="Referral code"
          error={errors["code"]}
          hint={editing ? "A link's code can't change — people may already be using it." : "Optional — leave empty for a random code like AFF-7K2M9Q."}
        >
          <Input
            {...inputA11y("link-code", errors["code"])}
            className={cn("h-10 font-mono uppercase", errors["code"] && "border-destructive")}
            value={form.code}
            maxLength={24}
            disabled={Boolean(editing)}
            placeholder="AFF-XXXXXX"
            onChange={(e) => set("code", e.target.value.toUpperCase().replace(/\s+/g, "-"))}
          />
        </FormField>

        <div className="space-y-1.5">
          <p id="link-landing-label" className="text-xs font-medium">
            Landing page <span className="text-destructive">*</span>
          </p>
          <div id="link-landing" role="radiogroup" aria-labelledby="link-landing-label" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {landings.map((p) => {
              const active = form.landing === p.value;
              return (
                <button
                  key={p.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => set("landing", p.value)}
                  className={cn(
                    "rounded-lg border px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    active ? "border-primary/40 bg-primary-soft/60" : "border-border hover:bg-surface",
                  )}
                >
                  <span className="block text-sm font-medium">{p.label}</span>
                  <span className="block text-[11px] text-muted-foreground">{LANDING_HELP[p.value]}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface/60 p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold">
            <Link2 className="size-3.5 text-primary" />
            Referral URL
          </p>
          <p className="mt-2 break-all font-mono text-sm" aria-live="polite">
            {url}
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-muted-foreground">
              {editing ? "Updates when you save." : form.code ? "Starts tracking once you create the link." : "The code is assigned when you create the link."}
            </p>
            {editing ? (
              <Button type="button" size="sm" variant="outline" onClick={() => copyLink(url)}>
                <Copy className="size-4" />
                Copy Link
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
        <Button type="submit" disabled={busy} className="w-full sm:w-auto">
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          {editing ? "Save changes" : "Create link"}
        </Button>
      </div>
    </form>
  );
}

function Created({ link, onAnother, onClose }: { link: ApiAffiliateLink; onAnother: () => void; onClose: () => void }) {
  const url = referralUrl(link.path);
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
      <span className="grid size-14 place-items-center rounded-full bg-success-soft text-success">
        <CheckCircle2 className="size-7" />
      </span>
      <h3 className="mt-4 text-lg font-semibold">Your link is ready</h3>
      <p className="mt-1 max-w-xs text-sm text-muted-foreground">
        Share it anywhere — clicks and sign-ups through it are credited to you.
      </p>
      <div className="mt-5 w-full rounded-xl border border-border bg-surface/60 p-4 text-left">
        <p className="text-xs text-muted-foreground">
          {link.name} · <span className="font-mono">{link.code}</span>
        </p>
        <p className="mt-1 break-all font-mono text-sm">{url}</p>
      </div>
      <Button className="mt-4 w-full" onClick={() => copyLink(url)}>
        <Copy className="size-4" />
        Copy Link
      </Button>
      <div className="mt-2 flex w-full gap-2">
        <Button variant="outline" className="flex-1" onClick={onAnother}>
          Create another
        </Button>
        <Button variant="outline" className="flex-1" onClick={onClose}>
          Done
        </Button>
      </div>
    </div>
  );
}

/** Create or edit a real referral link (MySQL). `editing` null = create. Staff pass `affiliateId`. */
export function ReferralLinkDrawer({
  open,
  onOpenChange,
  editing,
  affiliateId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: ApiAffiliateLink | null;
  affiliateId?: string | undefined;
}) {
  const [created, setCreated] = useState<ApiAffiliateLink | null>(null);
  const [formKey, setFormKey] = useState(0);
  const session = open ? (editing?.id ?? "new") : null;
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  if (session !== openedFor) {
    setOpenedFor(session);
    if (session) {
      setCreated(null);
      setFormKey((k) => k + 1);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-background p-0 sm:max-w-lg">
        <div className="border-b border-border px-6 py-5 pr-12">
          <SheetTitle>{editing ? "Edit referral link" : "Create referral link"}</SheetTitle>
          <SheetDescription>
            {editing
              ? `${editing.name} · created ${new Date(editing.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}`
              : "Make a separate link for each place you share, so you can see which one works best."}
          </SheetDescription>
        </div>
        {created ? (
          <Created
            link={created}
            onAnother={() => {
              setCreated(null);
              setFormKey((k) => k + 1);
            }}
            onClose={() => onOpenChange(false)}
          />
        ) : (
          <LinkForm
            key={`${editing?.id ?? "new"}-${formKey}`}
            editing={editing}
            affiliateId={affiliateId}
            onDone={(link) => (editing ? onOpenChange(false) : setCreated(link))}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
