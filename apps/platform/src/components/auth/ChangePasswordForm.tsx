import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authApi, DEFAULT_PASSWORD_POLICY, passwordChecks, type ApiUser } from "@/api/auth";
import { ApiError, errorMessage } from "@/api/client";
import { cn } from "@/lib/utils";
import { PasswordInput } from "./PasswordInput";

type Field = "current" | "next" | "confirm";
type Errors = Partial<Record<Field, string>>;
const ORDER: Field[] = ["current", "next", "confirm"];
const fid = (f: Field) => `cp-${f}`;

/**
 * Change the signed-in user's password through POST /api/auth/change-password. Used by
 * every portal (the /change-password page, including the forced change after an admin
 * reset). The rules shown come from the API's password policy.
 */
export function ChangePasswordForm({
  forced = false,
  onSuccess,
}: {
  /** After an admin reset: the "current" password is the temporary one. */
  forced?: boolean;
  onSuccess?: (user: ApiUser) => void;
}) {
  const policyQuery = useQuery({
    queryKey: ["auth", "password-policy"],
    queryFn: authApi.passwordPolicy,
    staleTime: Infinity,
  });
  const policy = policyQuery.data ?? DEFAULT_PASSWORD_POLICY;
  const [form, setForm] = useState<Record<Field, string>>({ current: "", next: "", confirm: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "success">("idle");
  const [tried, setTried] = useState(false);
  const busy = status !== "idle";

  const checks = passwordChecks(form.next, policy);
  const passed = checks.filter((c) => c.ok).length;
  const score = !form.next
    ? 0
    : passed < checks.length
      ? Math.min(2, Math.ceil((passed / checks.length) * 3))
      : form.next.length >= policy.minLength + 4
        ? 4
        : 3;
  const strength = ["", "Weak", "Fair", "Good", "Strong"][score];
  const bar = ["bg-muted", "bg-destructive", "bg-warning", "bg-primary", "bg-success"][score];

  function validate(f: Record<Field, string>): Errors {
    const e: Errors = {};
    if (!f.current)
      e.current = forced
        ? "Enter the temporary password you were given."
        : "Enter your current password.";
    if (!f.next) e.next = "Enter a new password.";
    else if (f.next.length > policy.maxLength)
      e.next = `Keep the password under ${policy.maxLength} characters.`;
    else if (passwordChecks(f.next, policy).some((c) => !c.ok))
      e.next = "The new password needs to meet all the requirements below.";
    else if (f.next === f.current) e.next = "Choose a password you haven't used here before.";
    if (!f.confirm) e.confirm = "Confirm your new password.";
    else if (f.confirm !== f.next) e.confirm = "The passwords don't match.";
    return e;
  }

  const set = (k: Field, v: string) => {
    const next = { ...form, [k]: v };
    setForm(next);
    setFormError(null);
    if (tried) setErrors(validate(next));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    const found = validate(form);
    setErrors(found);
    const first = ORDER.find((k) => found[k]);
    if (first) return document.getElementById(fid(first))?.focus();

    setStatus("loading");
    try {
      const user = await authApi.changePassword(form.current, form.next, form.confirm);
      setStatus("success");
      setForm({ current: "", next: "", confirm: "" });
      setTried(false);
      onSuccess?.(user);
    } catch (err) {
      setStatus("idle");
      if (err instanceof ApiError && err.status === 422 && Object.keys(err.errors).length) {
        setErrors(err.errors as Errors);
        const firstApi = ORDER.find((k) => err.errors[k]);
        if (firstApi) document.getElementById(fid(firstApi))?.focus();
        else setFormError(err.message);
      } else setFormError(errorMessage(err, "Couldn't change your password. Please try again."));
    }
  }

  return (
    <form className="space-y-4" onSubmit={(e) => void submit(e)} noValidate aria-busy={busy}>
      {formError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive-soft px-3 py-2.5 text-sm font-medium text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          {formError}
        </div>
      ) : null}
      {status === "success" ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-success/20 bg-success-soft px-3 py-2.5 text-sm font-medium text-success"
        >
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
          Password changed successfully.
        </div>
      ) : null}

      <PasswordInput
        id={fid("current")}
        label={forced ? "Temporary password" : "Current password"}
        autoComplete="current-password"
        placeholder={forced ? "The password you were given" : "Enter your current password"}
        value={form.current}
        disabled={busy}
        onChange={(e) => set("current", e.target.value)}
        error={errors.current}
      />
      <div className="space-y-2">
        <PasswordInput
          id={fid("next")}
          label="New password"
          autoComplete="new-password"
          placeholder="Create a new password"
          value={form.next}
          disabled={busy}
          maxLength={policy.maxLength}
          onChange={(e) => set("next", e.target.value)}
          error={errors.next}
        />
        <div className="flex items-center gap-2" aria-hidden={!form.next}>
          <div className="grid flex-1 grid-cols-4 gap-1">
            {[1, 2, 3, 4].map((i) => (
              <span
                key={i}
                className={cn("h-1 rounded-full", form.next && i <= score ? bar : "bg-muted")}
              />
            ))}
          </div>
          <span className="w-12 text-right text-xs font-medium" aria-live="polite">
            {strength}
          </span>
        </div>
        <ul className="grid gap-1 text-xs sm:grid-cols-2" aria-label="Password requirements">
          {checks.map((c) => (
            <li key={c.id} className={c.ok ? "text-success" : "text-muted-foreground"}>
              {c.ok ? "✓" : "○"} {c.label}
            </li>
          ))}
        </ul>
      </div>
      <PasswordInput
        id={fid("confirm")}
        label="Confirm new password"
        autoComplete="new-password"
        placeholder="Enter the new password again"
        value={form.confirm}
        disabled={busy}
        onChange={(e) => set("confirm", e.target.value)}
        error={errors.confirm}
      />

      <Button type="submit" size="lg" className="h-11 w-full" disabled={busy}>
        {status === "loading" ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            Changing password...
          </>
        ) : status === "success" ? (
          <>
            <CheckCircle2 className="size-4" />
            Password changed
          </>
        ) : (
          "Change password"
        )}
      </Button>
    </form>
  );
}
