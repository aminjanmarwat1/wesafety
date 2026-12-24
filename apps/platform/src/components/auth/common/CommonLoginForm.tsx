import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { AlertCircle, ArrowRight, CheckCircle2, Loader2, Mail, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ROLE_LABEL, signInPortal, type AnyRole } from "@/lib/portalAuth";
import { openCentralDashboard } from "@/lib/superAdminAuth";
import { cn } from "@/lib/utils";
import { ForgotPasswordDialog } from "../ForgotPasswordDialog";
import { LoginInput } from "../LoginInput";
import { PasswordInput } from "../PasswordInput";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Pause on the success state so it registers before the dashboard opens. */
const SUCCESS_PAUSE_MS = 600;

type Status = "idle" | "loading" | "success";

/**
 * The shared sign-in for Admin / Manager, Affiliate, Sales Agent and Learner accounts.
 * The account decides the role, and the role decides where you land.
 */
export function CommonLoginForm() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [secondFactor, setSecondFactor] = useState("");
  const [factorRequired, setFactorRequired] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [errors, setErrors] = useState<{
    email?: string | undefined;
    password?: string | undefined;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [signedIn, setSignedIn] = useState<{
    role: AnyRole;
    /** Display name of the role — several roles (Admin, Support, Finance, Marketing) share one portal. */
    label: string;
    name: string;
    mustChange: boolean;
  } | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);
  const busy = status !== "idle";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const next: typeof errors = {};
    if (!EMAIL_PATTERN.test(email.trim())) next.email = "Please enter a valid email address.";
    if (!password) next.password = "Password is required.";
    setErrors(next);
    if (next.email) return document.getElementById("login-email")?.focus();
    if (next.password) return document.getElementById("login-password")?.focus();

    setStatus("loading");
    const result = await signInPortal(email, password, { rememberMe, secondFactor });
    if (!result.success) {
      setStatus("idle");
      setFormError(result.message);
      if (result.code === "mfa_required" || result.code === "mfa_invalid") {
        setFactorRequired(true);
        requestAnimationFrame(() => document.getElementById("login-second-factor")?.focus());
        return;
      }
      requestAnimationFrame(() => document.getElementById("login-password")?.focus());
      return;
    }

    setStatus("success");
    const label =
      result.role === "admin" && result.roleName ? result.roleName : ROLE_LABEL[result.role];
    setSignedIn({
      role: result.role,
      label,
      name: result.name,
      mustChange: result.mustChangePassword,
    });
    // A reset password has to be replaced before any dashboard opens.
    if (result.mustChangePassword) {
      setTimeout(() => void navigate({ to: "/change-password" }), SUCCESS_PAUSE_MS);
      return;
    }
    if (result.role === "superAdmin") {
      // The Super Admin dashboard is the WeSafety Central Platform shell, which the unified server
      // (apps/website/local-server.cjs) serves only to a verified Super Admin session. That needs a
      // real page load, not a client-side route change inside this app.
      setTimeout(() => {
        if (!openCentralDashboard()) void navigate({ to: "/dashboard" });
      }, SUCCESS_PAUSE_MS);
      return;
    }
    setTimeout(() => {
      // The destination depends on the role, so it isn't a compile-time route literal.
      // Welcome toast once the dashboard is open, so it isn't lost with this page.
      void navigate({ to: result.home as "/" }).then(() =>
        toast.success("Welcome back!", {
          description: `Signed in as ${result.name} · ${label}.`,
        }),
      );
    }, SUCCESS_PAUSE_MS);
  }

  return (
    <div className="w-full max-w-sm">
      <h1 className="text-2xl font-semibold tracking-[-0.02em] text-foreground">Welcome back</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">Sign in to your TST Partner account.</p>

      <form className="mt-8 space-y-4" onSubmit={handleSubmit} noValidate aria-busy={busy}>
        {formError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive-soft px-3 py-2.5 text-sm font-medium text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            {formError}
          </div>
        ) : null}

        {status === "success" && signedIn ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-success/20 bg-success-soft px-3 py-2.5 text-sm font-medium text-success"
          >
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            {signedIn.mustChange
              ? "Signed in — you need to set a new password first…"
              : `Opening your ${signedIn.label} dashboard…`}
          </div>
        ) : null}

        <LoginInput
          id="login-email"
          label="Email Address"
          icon={<Mail className="size-4" />}
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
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
          id="login-password"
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
            id="login-second-factor"
            label="Authenticator or recovery code"
            icon={<ShieldCheck className="size-4" />}
            autoComplete="one-time-code"
            value={secondFactor}
            maxLength={64}
            disabled={busy}
            onChange={(event) => setSecondFactor(event.target.value)}
          />
        )}
        <div className="flex items-center justify-between">
          <label
            htmlFor="login-remember"
            className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground"
          >
            <Checkbox
              id="login-remember"
              checked={rememberMe}
              disabled={busy}
              onCheckedChange={(v) => setRememberMe(Boolean(v))}
            />
            Remember me
          </label>
          <button
            type="button"
            onClick={() => setForgotOpen(true)}
            className="rounded-sm text-sm font-medium text-primary outline-none transition-colors hover:underline focus-visible:ring-1 focus-visible:ring-ring"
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
              Signing in...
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

      <div className="mt-5 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
        <ShieldCheck className="size-3.5" />
        One account, one dashboard — matched to your role
      </div>

      <div className="mt-8 border-t border-border pt-6 text-center text-sm text-muted-foreground">
        New learner?
        <Button asChild variant="outline" className="mt-3 h-10 w-full">
          <Link to="/student/register">Create a learner account</Link>
        </Button>
        <p className="mt-3 text-xs">
          Want to refer learners?{" "}
          <Link to="/affiliate/register" className="font-medium text-primary hover:underline">
            Apply to become an affiliate
          </Link>
          . Agent and admin accounts are created by TST.
        </p>
      </div>

      <ForgotPasswordDialog open={forgotOpen} onOpenChange={setForgotOpen} initialEmail={email} />
    </div>
  );
}
