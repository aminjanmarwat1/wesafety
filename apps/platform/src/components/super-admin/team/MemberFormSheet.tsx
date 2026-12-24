import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Camera, Loader2, ShieldCheck, Trash2 } from "lucide-react";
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { errorMessage } from "@/api/client";
import {
  DEPARTMENTS,
  suggestUsername,
  TEAM_ROLES,
  TeamFieldError,
  validateMember,
  validateUsername,
  type Department,
  type MemberInput,
  type TeamMember,
  type TeamRole,
  type TeamStatus,
} from "@/api/team";
import { useTeamActions } from "@/hooks/useTeam";
import { cn } from "@/lib/utils";
import { FormField } from "../../admin/common/FormBits";
import { focusById, inputA11y } from "../../admin/common/formUtils";
import { passwordStrength } from "../../admin/profile/profileMeta";
import { PasswordInput } from "../../auth/PasswordInput";
import { resizePhoto } from "../../student/profile/photo";
import { MemberAvatar } from "./MemberAvatar";
import { usePasswordPolicy } from "@/hooks/useAccountSettings";
import type { PasswordPolicy } from "@/api/auth";

type Form = MemberInput & { username: string; password: string; confirm: string };
type Errors = Partial<Record<keyof Form, string>>;

const ORDER: (keyof Form)[] = [
  "name",
  "email",
  "phone",
  "department",
  "jobTitle",
  "role",
  "username",
  "password",
  "confirm",
  "status",
];
const fid = (k: keyof Form) => `tm-${k}`;

function Legend({ children }: { children: ReactNode }) {
  return (
    <legend className="mb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
      {children}
    </legend>
  );
}

/** Instant checks; the API re-validates and also reports duplicate emails / usernames. */
function validate(f: Form, mode: "create" | "edit", policy: PasswordPolicy): Errors {
  const e: Errors = { ...validateMember(f) };
  if (mode === "create") {
    const u = validateUsername(f.username);
    if (u) e.username = u;
    if (!f.password) e.password = "Set a temporary password.";
    else if (passwordStrength(f.password, policy).checks.some((c) => !c.ok))
      e.password = "The password needs to meet all the requirements below.";
    if (!f.confirm) e.confirm = "Confirm the temporary password.";
    else if (f.confirm !== f.password) e.confirm = "The passwords don't match.";
  }
  return e;
}

/**
 * Add or edit a team member (remount with a new `key` each time it opens). Super Admin is
 * never offered as a role — it stays a separate, protected account.
 */
export function MemberFormSheet({
  mode,
  member,
  open,
  onOpenChange,
}: {
  mode: "create" | "edit";
  member?: TeamMember | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { create, update } = useTeamActions();
  const busy = create.isPending || update.isPending;
  const photoInput = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<Form>(() => ({
    name: member?.name ?? "",
    email: member?.email ?? "",
    phone: member?.phone ?? "",
    department: member?.department ?? "",
    jobTitle: member?.jobTitle ?? "",
    role: member?.role ?? "",
    status: member?.status ?? "active",
    photo: member?.photo ?? null,
    username: member?.username ?? "",
    password: "",
    confirm: "",
  }));
  const [usernameTouched, setUsernameTouched] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [tried, setTried] = useState(false);
  const policy = usePasswordPolicy();
  const strength = passwordStrength(form.password, policy);
  const bar = ["bg-destructive", "bg-destructive", "bg-warning", "bg-primary", "bg-success"][
    strength.score
  ];

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    let next = { ...form, [k]: v };
    // Suggest a username from the email until the Super Admin types one.
    if (mode === "create" && k === "email" && !usernameTouched)
      next = {
        ...next,
        username: String(v).includes("@") ? suggestUsername(String(v)) : next.username,
      };
    setForm(next);
    if (tried) setErrors(validate(next, mode, policy));
  };

  async function onPhoto(file: File | null) {
    if (!file) return;
    try {
      set("photo", await resizePhoto(file));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "We couldn't use that image.");
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    const found = validate(form, mode, policy);
    setErrors(found);
    const first = ORDER.find((k) => found[k]);
    if (first) {
      focusById(fid(first));
      return;
    }
    try {
      if (mode === "create") {
        const m = await create.mutateAsync({ ...form, username: form.username.trim() });
        toast.success("Team member created", {
          description: `${m.name} was added as ${TEAM_ROLES.find((r) => r.value === m.role)!.label}.`,
        });
      } else if (member) {
        await update.mutateAsync({ id: member.id, input: form });
        toast.success("Changes saved", {
          description: `${form.name.trim()}'s details were updated.`,
        });
      }
      onOpenChange(false);
    } catch (err) {
      if (err instanceof TeamFieldError) {
        // Show every field the API rejected; focus the first one in form order.
        setErrors((x) => ({ ...x, ...err.errors }));
        const first = ORDER.find((k) => err.errors[k]);
        if (first) focusById(fid(first));
        else toast.error(Object.values(err.errors)[0] ?? err.message);
      } else toast.error(errorMessage(err, "Couldn't save. Please try again."));
    }
  }

  const select = (
    k: "department" | "role" | "status",
    placeholder: string,
    options: { value: string; label: string }[],
  ) => (
    <Select
      value={form[k]}
      onValueChange={(v) => set(k, v as Department & TeamRole & TeamStatus)}
      disabled={busy}
    >
      <SelectTrigger
        id={fid(k)}
        aria-invalid={Boolean(errors[k])}
        aria-describedby={errors[k] ? `${fid(k)}-error` : undefined}
        className={cn("h-10", errors[k] && "border-destructive")}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <Sheet open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <SheetContent className="flex h-full w-full flex-col gap-0 p-0 sm:max-w-lg">
        <SheetHeader className="border-b border-border px-6 py-5 text-left">
          <SheetTitle>{mode === "create" ? "Add team member" : "Edit team member"}</SheetTitle>
          <SheetDescription>
            {mode === "create"
              ? "Create an account for a new member of the TST team."
              : `Update ${member?.name ?? "this member"}'s profile, role and status.`}
          </SheetDescription>
        </SheetHeader>

        <form onSubmit={(e) => void submit(e)} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-7 overflow-y-auto px-6 py-5">
            <fieldset className="space-y-4" disabled={busy}>
              <Legend>Personal information</Legend>
              <div className="flex items-center gap-4">
                <MemberAvatar
                  name={form.name || "New member"}
                  photo={form.photo}
                  className="size-14 text-base"
                />
                <div className="flex flex-wrap gap-2">
                  <input
                    ref={photoInput}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    tabIndex={-1}
                    aria-hidden="true"
                    onChange={(e) => {
                      void onPhoto(e.target.files?.[0] ?? null);
                      e.target.value = "";
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => photoInput.current?.click()}
                  >
                    <Camera className="size-4" />
                    {form.photo ? "Change photo" : "Upload photo"}
                  </Button>
                  {form.photo ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => set("photo", null)}
                    >
                      <Trash2 className="size-4" />
                      Remove
                    </Button>
                  ) : null}
                  <p className="w-full text-[11px] text-muted-foreground">
                    Optional · JPG, PNG or WebP, up to 5 MB
                  </p>
                </div>
              </div>
              <FormField id={fid("name")} label="Full name" required error={errors.name}>
                <Input
                  {...inputA11y(fid("name"), errors.name)}
                  autoComplete="off"
                  value={form.name}
                  onChange={(e) => set("name", e.target.value)}
                  placeholder="Full name"
                />
              </FormField>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField id={fid("email")} label="Email" required error={errors.email}>
                  <Input
                    {...inputA11y(fid("email"), errors.email)}
                    type="email"
                    autoComplete="off"
                    value={form.email}
                    onChange={(e) => set("email", e.target.value)}
                    placeholder="name@tstpartner.com"
                  />
                </FormField>
                <FormField id={fid("phone")} label="Phone" required error={errors.phone}>
                  <Input
                    {...inputA11y(fid("phone"), errors.phone)}
                    type="tel"
                    value={form.phone}
                    onChange={(e) => set("phone", e.target.value)}
                    placeholder="+92 300 1234567"
                  />
                </FormField>
              </div>
            </fieldset>

            <fieldset className="space-y-4" disabled={busy}>
              <Legend>Work information</Legend>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  id={fid("department")}
                  label="Department"
                  required
                  error={errors.department}
                >
                  {select(
                    "department",
                    "Choose a department",
                    DEPARTMENTS.map((d) => ({ value: d, label: d })),
                  )}
                </FormField>
                <FormField id={fid("jobTitle")} label="Job title" required error={errors.jobTitle}>
                  <Input
                    {...inputA11y(fid("jobTitle"), errors.jobTitle)}
                    value={form.jobTitle}
                    onChange={(e) => set("jobTitle", e.target.value)}
                    placeholder="e.g. Sales Manager"
                  />
                </FormField>
              </div>
              <FormField
                id={fid("role")}
                label="Role"
                required
                error={errors.role}
                hint={
                  form.role
                    ? TEAM_ROLES.find((r) => r.value === form.role)?.description
                    : "Controls what this member can see and do."
                }
              >
                {select("role", "Choose a role", TEAM_ROLES)}
              </FormField>
              <p className="flex items-start gap-2 rounded-lg bg-surface px-3 py-2.5 text-xs text-muted-foreground">
                <ShieldCheck className="mt-px size-3.5 shrink-0 text-primary" />
                Super Admin is a separate, protected role and can't be assigned here.
              </p>
            </fieldset>

            <fieldset className="space-y-4" disabled={busy}>
              <Legend>Account</Legend>
              {mode === "create" ? (
                <>
                  <FormField
                    id={fid("username")}
                    label="Username"
                    required
                    error={errors.username}
                    hint="Suggested from the email — you can change it."
                  >
                    <Input
                      {...inputA11y(fid("username"), errors.username)}
                      autoComplete="off"
                      value={form.username}
                      onChange={(e) => {
                        setUsernameTouched(true);
                        set("username", e.target.value.toLowerCase());
                      }}
                      placeholder="e.g. ahmed_khan"
                    />
                  </FormField>
                  <div className="space-y-2">
                    <PasswordInput
                      id={fid("password")}
                      label="Temporary password"
                      autoComplete="new-password"
                      placeholder="Create a temporary password"
                      value={form.password}
                      onChange={(e) => set("password", e.target.value)}
                      error={errors.password}
                    />
                    <div className="flex items-center gap-2" aria-hidden={!form.password}>
                      <div className="grid flex-1 grid-cols-4 gap-1">
                        {[1, 2, 3, 4].map((i) => (
                          <span
                            key={i}
                            className={cn(
                              "h-1 rounded-full",
                              form.password && i <= strength.score ? bar : "bg-muted",
                            )}
                          />
                        ))}
                      </div>
                      <span className="w-12 text-right text-xs font-medium" aria-live="polite">
                        {strength.label}
                      </span>
                    </div>
                    <ul
                      className="grid gap-1 text-xs sm:grid-cols-2"
                      aria-label="Password requirements"
                    >
                      {strength.checks.map((c) => (
                        <li key={c.id} className={c.ok ? "text-success" : "text-muted-foreground"}>
                          {c.ok ? "✓" : "○"} {c.label}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <PasswordInput
                    id={fid("confirm")}
                    label="Confirm password"
                    autoComplete="new-password"
                    placeholder="Enter it again"
                    value={form.confirm}
                    onChange={(e) => set("confirm", e.target.value)}
                    error={errors.confirm}
                  />
                </>
              ) : (
                <FormField
                  id="tm-username-ro"
                  label="Username"
                  error={undefined}
                  hint="Usernames can't be changed."
                >
                  <Input
                    id="tm-username-ro"
                    value={form.username}
                    readOnly
                    disabled
                    className="h-10"
                  />
                </FormField>
              )}
              <FormField
                id={fid("status")}
                label="Account status"
                required
                error={errors.status}
                hint={
                  form.status === "pending"
                    ? "Pending: the member hasn't signed in yet."
                    : form.status === "inactive"
                      ? "Inactive members can't sign in."
                      : "Active members can sign in straight away."
                }
              >
                {select("status", "Choose a status", [
                  { value: "active", label: "Active" },
                  { value: "pending", label: "Pending" },
                  { value: "inactive", label: "Inactive" },
                ])}
              </FormField>
            </fieldset>
          </div>

          <SheetFooter className="flex-row justify-end gap-2 border-t border-border px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              {busy ? "Saving..." : mode === "create" ? "Create Team Member" : "Save Changes"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
