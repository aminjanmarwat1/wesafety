import { useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Toaster } from "@/components/ui/sonner";
import { BrandMark } from "@/components/layout/Sidebar";
import { openCentralDashboard, signInSuperAdmin } from "@/lib/superAdminAuth";
import { cn } from "@/lib/utils";
import { ForgotPasswordDialog } from "./ForgotPasswordDialog";
import { LoginFooter } from "./LoginFooter";
import { LoginInput } from "./LoginInput";
import { PasswordInput } from "./PasswordInput";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Status = "idle" | "loading" | "success";

/**
 * `/secure-admin-login` — the private Super Admin sign-in. Accepts only the Super Admin
 * account; everyone else signs in at `/login`. Deliberately quiet: no links to or from
 * the public sign-in, and the same error for any account that isn't the Super Admin.
 */
export function SecureAdminLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [secondFactor, setSecondFactor] = useState("");
  const [factorRequired, setFactorRequired] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [errors, setErrors] = useState<{
    email?: string | undefined;
    password?: string | undefined;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [mustChange, setMustChange] = useState(false);
  const busy = status !== "idle";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const next: typeof errors = {};
    if (!EMAIL_PATTERN.test(email.trim())) next.email = "Please enter a valid email address.";
    if (!password) next.password = "Password is required.";
    setErrors(next);
    if (next.email) return document.getElementById("sa-email")?.focus();
    if (next.password) return document.getElementById("sa-password")?.focus();

    setStatus("loading");
    const result = await signInSuperAdmin(email, password, { rememberMe, secondFactor });
    if (!result.success) {
      setStatus("idle");
      setFormError(result.message);
      if (result.code === "mfa_required" || result.code === "mfa_invalid") {
        setFactorRequired(true);
        requestAnimationFrame(() => document.getElementById("sa-second-factor")?.focus());
        return;
      }
      requestAnimationFrame(() => document.getElementById("sa-password")?.focus());
      return;
    }
    setStatus("success");
    // A reset password has to be replaced before the dashboard opens.
    if (result.mustChangePassword) {
      setMustChange(true);
      setTimeout(() => void navigate({ to: "/change-password" }), 500);
      return;
    }
    // Welcome toast once the dashboard is open, so it isn't lost with this page.
    // Full page load: /dashboard is the WeSafety Central Platform, served by the unified server.
    setTimeout(() => {
      if (!openCentralDashboard()) {
        void navigate({ to: "/dashboard" }).then(() => toast.success("Welcome back, Super Admin."));
      }
    }, 500);
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-surface px-4 py-12">
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        <div className="absolute -top-40 left-1/2 size-[560px] -translate-x-1/2 rounded-full bg-primary/[0.06] blur-3xl" />
        <div className="absolute inset-0 text-primary opacity-[0.05] [background-image:radial-gradient(circle_at_1px_1px,currentColor_1px,transparent_0)] [background-size:22px_22px]" />
      </div>

      <div className="relative w-full max-w-[420px]">
        <div className="app-nav mb-6 flex justify-center">
          <BrandMark />
        </div>

        <div className="rounded-2xl border border-border bg-card p-7 shadow-card sm:p-8">
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
              <Lock className="size-[18px]" />
            </span>
            <div>
              <span className="inline-flex items-center rounded-full border border-primary/15 bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary">
                Restricted access
              </span>
              <h1 className="mt-1 text-xl font-semibold tracking-[-0.02em] text-foreground">
                Super Admin sign in
              </h1>
            </div>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            For authorized platform administrators only.
          </p>

          <form className="mt-6 space-y-4" onSubmit={handleSubmit} noValidate aria-busy={busy}>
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
                {mustChange
                  ? "Signed in — you need to set a new password first…"
                  : "Opening the Super Admin dashboard…"}
              </div>
            ) : null}

            <LoginInput
              id="sa-email"
              label="Email Address"
              icon={<Mail className="size-4" />}
              type="email"
              autoComplete="username"
              placeholder="admin@example.com"
              value={email}
              disabled={busy}
              onChange={(e) => {
                setEmail(e.target.value);
                setFormError(null);
                if (errors.email) setErrors((p) => ({ ...p, email: undefined }));
              }}
              error={errors.email}
            />
            <PasswordInput
              id="sa-password"
              label="Password"
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              disabled={busy}
              onChange={(e) => {
                setPassword(e.target.value);
                setFormError(null);
                if (errors.password) setErrors((p) => ({ ...p, password: undefined }));
              }}
              error={errors.password}
            />
            {factorRequired && (
              <LoginInput
                id="sa-second-factor"
                label="Authenticator or recovery code"
                icon={<ShieldCheck className="size-4" />}
                autoComplete="one-time-code"
                value={secondFactor}
                maxLength={64}
                disabled={busy}
                onChange={(event) => setSecondFactor(event.target.value)}
              />
            )}
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="sa-remember"
                className="flex w-fit cursor-pointer items-center gap-2 text-sm text-muted-foreground"
              >
                <Checkbox
                  id="sa-remember"
                  checked={rememberMe}
                  disabled={busy}
                  onCheckedChange={(v) => setRememberMe(Boolean(v))}
                />
                Keep me signed in on this device
              </label>
              <button
                type="button"
                onClick={() => setForgotOpen(true)}
                className="shrink-0 rounded-sm text-sm font-medium text-primary outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
              >
                Forgot password?
              </button>
            </div>

            <Button
              type="submit"
              size="lg"
              className={cn(
                "h-11 w-full",
                status === "success" && "bg-success hover:bg-success disabled:opacity-100",
              )}
              disabled={busy}
            >
              {status === "loading" ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Verifying...
                </>
              ) : status === "success" ? (
                <>
                  <CheckCircle2 className="size-4" />
                  Signed in
                </>
              ) : (
                <>
                  Sign In
                  <ArrowRight className="size-4" />
                </>
              )}
            </Button>
          </form>
        </div>

        <p className="mt-5 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5" />
          Super Admin accounts only
        </p>
      </div>
      <LoginFooter />
      <ForgotPasswordDialog open={forgotOpen} onOpenChange={setForgotOpen} initialEmail={email} />
      <Toaster position="top-right" />
    </div>
  );
}
