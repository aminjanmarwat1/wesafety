import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { CheckCircle2, Circle, KeyRound, Loader2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/layout/Sidebar";
import { ApiError, errorMessage } from "@/api/client";
import { authApi, passwordChecks } from "@/api/auth";
import { usePasswordPolicy } from "@/hooks/useAccountSettings";
import { cn } from "@/lib/utils";
import { ForgotPasswordDialog } from "./ForgotPasswordDialog";
import { PasswordInput } from "./PasswordInput";

/**
 * Opened from the password-reset email. The token is read once and removed from the address bar
 * (so it doesn't stay in the history); the server checks it (single use, expiry) when the new
 * password is submitted.
 */
export function ResetPasswordPage({ token: initialToken }: { token: string | undefined }) {
  const navigate = useNavigate();
  const policy = usePasswordPolicy();
  const [token] = useState(initialToken ?? "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{
    password?: string | undefined;
    confirm?: string | undefined;
  }>({});
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<"form" | "done" | "invalid">(
    /^[a-f0-9]{64}$/.test(initialToken ?? "") ? "form" : "invalid",
  );
  const [signInPath, setSignInPath] = useState<"/login" | "/admin" | "/secure-admin-login">("/login");
  const [forgotOpen, setForgotOpen] = useState(false);

  useEffect(() => {
    if (initialToken) void navigate({ to: "/reset-password", search: {}, replace: true });
  }, [initialToken, navigate]);

  const checks = passwordChecks(password, policy);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const next: typeof errors = {};
    if (!password) next.password = "Choose a new password.";
    else if (checks.some((c) => !c.ok))
      next.password = "Your password needs to meet all the requirements below.";
    if (!confirm) next.confirm = "Confirm your new password.";
    else if (confirm !== password) next.confirm = "The passwords don't match.";
    setErrors(next);
    if (next.password || next.confirm) return;
    setBusy(true);
    try {
      const r = await authApi.resetPassword(token, password, confirm);
      setSignInPath(r.signInPath);
      setState("done");
    } catch (err) {
      if (err instanceof ApiError && err.code === "reset_link_invalid") setState("invalid");
      else if (err instanceof ApiError && err.firstField) {
        const [field, message] = err.firstField;
        setErrors(field === "confirmPassword" ? { confirm: message } : { password: message });
      } else setErrors({ password: errorMessage(err, "Something went wrong. Please try again.") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-surface px-4 py-12">
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        <div className="absolute -top-40 left-1/2 size-[560px] -translate-x-1/2 rounded-full bg-primary/[0.06] blur-3xl" />
      </div>
      <div className="relative w-full max-w-[440px]">
        <div className="app-nav mb-6 flex justify-center">
          <BrandMark />
        </div>
        <div className="rounded-2xl border border-border bg-card p-7 shadow-card sm:p-8">
          {state === "done" ? (
            <div className="text-center" role="status">
              <span className="mx-auto grid size-12 place-items-center rounded-full bg-success-soft text-success">
                <CheckCircle2 className="size-6" />
              </span>
              <h1 className="mt-4 text-xl font-semibold">Password changed</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Sign in with your new password. For your security, you've been signed out on every
                device.
              </p>
              <Button asChild size="lg" className="mt-6 h-11 w-full">
                <Link to={signInPath}>Sign in</Link>
              </Button>
            </div>
          ) : state === "invalid" ? (
            <div className="text-center" role="status">
              <span className="mx-auto grid size-12 place-items-center rounded-full bg-destructive/10 text-destructive">
                <XCircle className="size-6" />
              </span>
              <h1 className="mt-4 text-xl font-semibold">This link can't be used</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Reset links work once and expire after a short time. Ask for a new one and use the
                latest email.
              </p>
              <Button size="lg" className="mt-6 h-11 w-full" onClick={() => setForgotOpen(true)}>
                Send a new link
              </Button>
              <Button asChild variant="ghost" className="mt-2 w-full">
                <Link to="/login">Back to sign in</Link>
              </Button>
            </div>
          ) : (
            <form onSubmit={(e) => void submit(e)} noValidate>
              <div className="flex items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
                  <KeyRound className="size-[18px]" />
                </span>
                <div>
                  <h1 className="text-lg font-semibold">Choose a new password</h1>
                  <p className="text-sm text-muted-foreground">
                    You'll sign in with it from now on.
                  </p>
                </div>
              </div>
              <div className="mt-6 space-y-4">
                <PasswordInput
                  id="reset-password"
                  label="New password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setErrors((x) => ({ ...x, password: undefined }));
                  }}
                  error={errors.password}
                />
                <ul
                  className="grid gap-1 text-xs sm:grid-cols-2"
                  aria-label="Password requirements"
                >
                  {checks.map((c) => (
                    <li
                      key={c.id}
                      className={cn(
                        "flex items-center gap-1.5",
                        c.ok ? "text-success" : "text-muted-foreground",
                      )}
                    >
                      {c.ok ? (
                        <CheckCircle2 className="size-3.5" />
                      ) : (
                        <Circle className="size-3.5" />
                      )}
                      {c.label}
                    </li>
                  ))}
                </ul>
                <PasswordInput
                  id="reset-confirm"
                  label="Confirm new password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => {
                    setConfirm(e.target.value);
                    setErrors((x) => ({ ...x, confirm: undefined }));
                  }}
                  error={errors.confirm}
                />
              </div>
              <Button type="submit" size="lg" className="mt-6 h-11 w-full" disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                Change password
              </Button>
            </form>
          )}
        </div>
      </div>
      <ForgotPasswordDialog open={forgotOpen} onOpenChange={setForgotOpen} />
    </div>
  );
}
