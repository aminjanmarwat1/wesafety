import { useState } from "react";
import { MfaSettings } from "@/components/account/MfaSettings";
import { Eye, EyeOff, KeyRound, Laptop, Loader2, LogOut, Monitor, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { errorMessage } from "@/api/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useSalesMutations } from "@/hooks/useSalesAgentPortal";
import { cn } from "@/lib/utils";
import { SalesFieldError, type AgentSession } from "@/api/sales";
import { FormField } from "../../admin/common/FormBits";
import { focusById, inputA11y } from "../../admin/common/formUtils";
import { ago, passwordStrength } from "../../admin/profile/profileMeta";
import { usePasswordPolicy } from "@/hooks/useAccountSettings";

function PasswordInput({
  id,
  value,
  onChange,
  error,
  autoComplete,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  error: string | undefined;
  autoComplete: string;
}) {
  const [show, setShow] = useState(false);
  const a11y = inputA11y(id, error);
  return (
    <div className="relative">
      <Input
        {...a11y}
        className={cn(a11y.className, "pr-10")}
        type={show ? "text" : "password"}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? "Hide password" : "Show password"}
        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
      >
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

const EMPTY = { current: "", next: "", confirm: "" };

function PasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { changePassword } = useSalesMutations();
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  const policy = usePasswordPolicy();
  const strength = passwordStrength(form.next, policy);
  const bar = ["bg-destructive", "bg-destructive", "bg-warning", "bg-primary", "bg-success"][
    strength.score
  ];
  const set = (k: keyof typeof EMPTY) => (v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };
  function close() {
    setForm(EMPTY);
    setErrors({});
    onClose();
  }
  async function submit() {
    const e: Record<string, string> = {};
    if (!form.current) e["current"] = "Enter your current password.";
    if (strength.checks.some((c) => !c.ok))
      e["next"] = "Your new password needs to meet all the requirements.";
    if (!form.confirm) e["confirm"] = "Enter your new password again.";
    else if (form.confirm !== form.next) e["confirm"] = "The passwords don't match.";
    if (Object.keys(e).length) {
      setErrors(e);
      focusById(`pw-${Object.keys(e)[0]}`);
      return;
    }
    setBusy(true);
    try {
      await changePassword(form);
      toast.success("Password changed successfully.", {
        description: "Other devices signed in to your account were signed out.",
      });
      close();
    } catch (error) {
      if (error instanceof SalesFieldError) {
        setErrors({ [error.field]: error.message });
        focusById(`pw-${error.field}`);
      } else toast.error(errorMessage(error, "Couldn't change your password. Try again."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Change password</DialogTitle>
          <DialogDescription>
            Choose a new password for signing in. Other devices will be signed out.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <FormField id="pw-current" label="Current password" required error={errors["current"]}>
            <PasswordInput
              id="pw-current"
              value={form.current}
              onChange={set("current")}
              error={errors["current"]}
              autoComplete="current-password"
            />
          </FormField>
          <FormField id="pw-next" label="New password" required error={errors["next"]}>
            <PasswordInput
              id="pw-next"
              value={form.next}
              onChange={set("next")}
              error={errors["next"]}
              autoComplete="new-password"
            />
          </FormField>
          {form.next ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <div className="grid flex-1 grid-cols-4 gap-1" aria-hidden="true">
                  {[1, 2, 3, 4].map((i) => (
                    <span
                      key={i}
                      className={cn("h-1 rounded-full", i <= strength.score ? bar : "bg-muted")}
                    />
                  ))}
                </div>
                <span className="w-12 text-right text-xs font-medium" aria-live="polite">
                  {strength.label}
                </span>
              </div>
            </div>
          ) : null}
          <ul className="grid gap-1 text-xs sm:grid-cols-2" aria-label="Password requirements">
            {strength.checks.map((c) => (
              <li key={c.id} className={cn(c.ok ? "text-success" : "text-muted-foreground")}>
                {c.ok ? "✓" : "○"} {c.label}
              </li>
            ))}
          </ul>
          <FormField
            id="pw-confirm"
            label="Confirm new password"
            required
            error={errors["confirm"]}
          >
            <PasswordInput
              id="pw-confirm"
              value={form.confirm}
              onChange={set("confirm")}
              error={errors["confirm"]}
              autoComplete="new-password"
            />
          </FormField>
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={close} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              Change password
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** "Edge on Windows" from the user agent, for the session you're using now. */
function thisBrowser() {
  if (typeof navigator === "undefined") return "Current browser";
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Chrome\//.test(ua)
      ? "Chrome"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Browser";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad/.test(ua)
        ? "iOS"
        : /Mac OS/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  return os ? `${browser} on ${os}` : browser;
}

export function ProfileSecurity({
  passwordChangedAt,
  sessions,
}: {
  passwordChangedAt: string;
  sessions: AgentSession[];
}) {
  const { revokeSessions } = useSalesMutations();
  const [pwOpen, setPwOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const others = sessions.filter((s) => !s.current);

  async function revoke(ids: string[] | "others") {
    setBusy(ids === "others" ? "others" : ids[0]!);
    try {
      const n = await revokeSessions(ids);
      toast.success(n === 1 ? "Session signed out." : `${n} sessions signed out.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't sign that session out.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="security-title" className="rounded-xl border border-border bg-card">
      <div className="border-b border-border px-5 py-4">
        <h2 id="security-title" className="text-sm font-semibold">
          Security
        </h2>
        <p className="text-xs text-muted-foreground">Your password and where you're signed in.</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-lg bg-primary-soft text-primary">
            <KeyRound className="size-4" />
          </span>
          <div>
            <p className="text-sm font-medium">Password</p>
            <p className="text-xs text-muted-foreground">Last changed {ago(passwordChangedAt)}</p>
          </div>
        </div>
        <Button variant="outline" className="h-9" onClick={() => setPwOpen(true)}>
          Change Password
        </Button>
      </div>
      <div className="px-5 py-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium">Active Sessions</p>
          {others.length ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-destructive hover:bg-destructive/5 hover:text-destructive"
              disabled={busy !== null}
              onClick={() => void revoke("others")}
            >
              {busy === "others" ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <LogOut className="size-3.5" />
              )}
              Sign out other sessions
            </Button>
          ) : null}
        </div>
        <ul className="divide-y divide-border/70" aria-label="Active sessions">
          {sessions.map((s) => {
            const Icon = s.current ? Laptop : /phone/i.test(s.device) ? Smartphone : Monitor;
            return (
              <li key={s.id} className="flex items-center gap-3 py-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                  <Icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {s.current ? thisBrowser() : s.os ? `${s.browser} on ${s.os}` : s.browser}
                    {s.current ? (
                      <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-medium text-success">
                        This device
                      </span>
                    ) : null}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {s.device} · {s.current ? "Signed in now" : `Signed in ${ago(s.signedInAt)}`}
                  </p>
                </div>
                <span className="hidden shrink-0 text-xs text-muted-foreground sm:block">
                  {s.current ? "Active now" : ago(s.lastActiveAt)}
                </span>
                {!s.current ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 shrink-0"
                    disabled={busy !== null}
                    aria-label={`Sign out ${s.device}`}
                    onClick={() => void revoke([s.id])}
                  >
                    {busy === s.id ? <Loader2 className="size-3.5 animate-spin" /> : "Sign out"}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
        {!others.length ? (
          <p className="mt-1 text-xs text-muted-foreground">
            You're only signed in on this device.
          </p>
        ) : null}
      </div>
      <PasswordDialog open={pwOpen} onClose={() => setPwOpen(false)} />
      <MfaSettings />
    </section>
  );
}
