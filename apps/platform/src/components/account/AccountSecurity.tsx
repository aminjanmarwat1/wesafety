import { useState } from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Laptop,
  Loader2,
  LogOut,
  MonitorSmartphone,
  Smartphone,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { ApiError, errorMessage } from "@/api/client";
import type { AccountSession } from "@/api/settings";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { useAccountSecurity, useSecurityActions } from "@/hooks/useAccountSettings";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../admin/affiliates/AffiliateBits";
import { ConfirmDialog } from "../admin/common/ConfirmDialog";
import { FormField } from "../admin/common/FormBits";
import { focusById, inputA11y } from "../admin/common/formUtils";
import { ago, dateTime, passwordStrength } from "../admin/profile/profileMeta";
import { SettingsCard } from "../admin/settings/SettingsBits";
import { MfaSettings } from "./MfaSettings";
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
const FIELDS = ["current", "next", "confirm"] as const;

/** Changes the real password (POST /api/auth/change-password); other sessions are signed out. */
export function PasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { changePassword } = useSecurityActions();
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
    setErrors(e);
    const first = FIELDS.find((k) => e[k]);
    if (first) return focusById(`pw-${first}`);
    setBusy(true);
    try {
      await changePassword(form);
      toast.success("Password changed successfully.", {
        description: "Other devices signed in to your account were signed out.",
      });
      close();
    } catch (error) {
      const fields = error instanceof ApiError ? error.errors : {};
      const hit = FIELDS.find((k) => fields[k]);
      if (hit) {
        setErrors({ [hit]: fields[hit] });
        focusById(`pw-${hit}`);
      } else toast.error(errorMessage(error, "Couldn't change your password. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && close()}>
      <DialogContent className="rounded-xl sm:max-w-md">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="space-y-4"
        >
          <DialogHeader>
            <DialogTitle>Change password</DialogTitle>
            <DialogDescription>
              Choose a new password for signing in. Other devices will be signed out.
            </DialogDescription>
          </DialogHeader>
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
          <div aria-live="polite">
            <div className="flex items-center gap-2">
              <div className="grid flex-1 grid-cols-4 gap-1" aria-hidden="true">
                {[1, 2, 3, 4].map((i) => (
                  <span
                    key={i}
                    className={cn("h-1.5 rounded-full", i <= strength.score ? bar : "bg-muted")}
                  />
                ))}
              </div>
              <span className="w-14 text-right text-xs font-medium">{strength.label}</span>
            </div>
            <ul className="mt-2 grid grid-cols-1 gap-1 text-xs sm:grid-cols-2">
              {strength.checks.map((c) => (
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
                    <XCircle className="size-3.5 opacity-50" />
                  )}
                  {c.label}
                </li>
              ))}
            </ul>
          </div>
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
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={close} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}
              Change password
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const sessionLabel = (s: Pick<AccountSession, "browser" | "os">) =>
  s.os ? `${s.browser} on ${s.os}` : s.browser;

function SessionRow({ s, onRevoke }: { s: AccountSession; onRevoke: () => void }) {
  const Icon = s.kind === "mobile" ? Smartphone : Laptop;
  return (
    <li className="flex items-center gap-3 px-5 py-4">
      <span
        className={cn(
          "grid size-10 shrink-0 place-items-center rounded-lg",
          s.current ? "bg-success-soft text-success" : "bg-muted text-muted-foreground",
        )}
      >
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
          {sessionLabel(s)}
          {s.current ? <ToneBadge tone="success" label="This device" /> : null}
        </p>
        <p className="text-xs text-muted-foreground">
          {s.device} · Signed in {dateTime(s.signedInAt)} ·{" "}
          {s.current ? "Active now" : `Last active ${ago(s.lastActiveAt).toLowerCase()}`}
        </p>
      </div>
      {s.current ? null : (
        <Button variant="outline" size="sm" className="h-8 shrink-0" onClick={onRevoke}>
          <LogOut className="size-3.5" />
          <span className="hidden sm:inline">Sign out</span>
          <span className="sr-only sm:hidden">Sign out {sessionLabel(s)}</span>
        </Button>
      )}
    </li>
  );
}

/**
 * Password, signed-in devices (and optionally recent sign-ins) for the signed-in user — real data
 * from GET /api/account/security, for any portal.
 */
export function AccountSecurity({
  accountLabel,
  showHistory = false,
}: {
  /** e.g. "affiliate account" */
  accountLabel: string;
  showHistory?: boolean;
}) {
  const q = useAccountSecurity();
  const { revokeSessions } = useSecurityActions();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [revoking, setRevoking] = useState<AccountSession | "others" | null>(null);

  if (q.error)
    return (
      <div className="rounded-xl border border-border bg-card py-10 shadow-card">
        <ErrorState title="We couldn't load your security settings" onRetry={q.refetch} />
      </div>
    );
  if (!q.data)
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading your security settings">
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-56 rounded-xl" />
      </div>
    );

  const sec = q.data;
  const others = sec.sessions.filter((s) => !s.current);

  return (
    <div className="space-y-5">
      <SettingsCard
        id="account-security-password"
        icon={<KeyRound className="size-4" />}
        title="Password"
        description="Use a strong password you don't use anywhere else."
        flush={false}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium">Change Password</p>
            <p className="text-xs text-muted-foreground">
              {sec.passwordChangeKnown
                ? `Last changed ${ago(sec.passwordChangedAt).toLowerCase()}.`
                : "Not changed since your account was created."}
            </p>
          </div>
          <Button variant="outline" onClick={() => setPasswordOpen(true)}>
            <KeyRound className="size-4" />
            Change Password
          </Button>
        </div>
      </SettingsCard>

      <SettingsCard
        id="account-security-sessions"
        icon={<MonitorSmartphone className="size-4" />}
        title="Login Sessions"
        description={`Devices signed in to your ${accountLabel}. Sign out any you don't recognise.`}
        action={
          others.length ? (
            <Button
              variant="outline"
              size="sm"
              className="h-8 shrink-0 text-destructive hover:text-destructive"
              onClick={() => setRevoking("others")}
            >
              Sign out all others
            </Button>
          ) : undefined
        }
      >
        <ul className="divide-y divide-border" aria-label="Signed-in devices">
          {sec.sessions.map((s) => (
            <SessionRow key={s.id} s={s} onRevoke={() => setRevoking(s)} />
          ))}
        </ul>
        <p className="px-5 py-3 text-xs text-muted-foreground">
          {others.length ? "" : "You're only signed in on this device. "}A session ends after{" "}
          {sec.policy.lifetimeHours} hours ({sec.policy.rememberDays} days with “Keep me signed
          in”), or after {sec.policy.idleMinutes} minutes without activity.
        </p>
      </SettingsCard>

      {showHistory ? (
        <SettingsCard
          id="account-security-history"
          icon={<History className="size-4" />}
          title="Recent sign-ins"
          description="The last sign-ins to your account and any wrong passwords."
        >
          {sec.logins.length ? (
            <ul className="divide-y divide-border" aria-label="Recent sign-ins">
              {sec.logins.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{l.device}</p>
                    <p className="text-xs text-muted-foreground">{dateTime(l.at)}</p>
                  </div>
                  <ToneBadge tone={l.success ? "success" : "danger"} label={l.note} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-4 text-sm text-muted-foreground">No sign-ins recorded yet.</p>
          )}
        </SettingsCard>
      ) : null}

      <MfaSettings />

      <PasswordDialog open={passwordOpen} onClose={() => setPasswordOpen(false)} />
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => !open && setRevoking(null)}
        title={revoking === "others" ? "Sign out of all other devices?" : "Sign out this device?"}
        description={
          revoking === "others"
            ? `${others.length} other session${others.length === 1 ? "" : "s"} will be signed out. You'll stay signed in here.`
            : `${revoking ? sessionLabel(revoking) : ""} will be signed out and need to sign in again.`
        }
        confirmLabel="Sign out"
        destructive
        onConfirm={async () => {
          if (!revoking) return;
          try {
            const n = await revokeSessions(revoking === "others" ? "others" : [revoking.id]);
            toast.success(
              revoking === "others"
                ? `Signed out of ${n} other session${n === 1 ? "" : "s"}.`
                : `${sessionLabel(revoking)} signed out.`,
            );
          } catch (error) {
            toast.error(errorMessage(error, "Couldn't sign out that session."));
          }
        }}
      />
    </div>
  );
}
