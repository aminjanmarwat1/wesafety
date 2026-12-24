import { useState } from "react";
import { MfaSettings } from "@/components/account/MfaSettings";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Laptop,
  Loader2,
  LogOut,
  ShieldCheck,
  Smartphone,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { errorMessage } from "@/api/client";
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
import { useProfileMutations } from "@/hooks/useAdminProfile";
import { cn } from "@/lib/utils";
import type { AdminProfile } from "@/services/adminProfileApi";
import { FieldError } from "@/services/adminStudentsApi";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { FormField } from "../common/FormBits";
import { focusById, inputA11y } from "../common/formUtils";
import { SectionCard } from "./ProfileSections";
import { ago, dateTime, longDate, passwordStrength } from "./profileMeta";
import { usePasswordPolicy } from "@/hooks/useAccountSettings";

// --- Password -------------------------------------------------------------------------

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

function PasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { changePassword } = useProfileMutations();
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  const policy = usePasswordPolicy();
  const strength = passwordStrength(form.next, policy);
  const set = (k: keyof typeof form) => (v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };
  function close() {
    setForm({ current: "", next: "", confirm: "" });
    setErrors({});
    onClose();
  }
  async function submit() {
    const e: Record<string, string> = {};
    if (!form.current) e["current"] = "Enter your current password.";
    if (strength.checks.some((c) => !c.ok))
      e["next"] = "Your new password needs to meet all the requirements.";
    if (form.confirm !== form.next) e["confirm"] = "The passwords don't match.";
    setErrors(e);
    const first = ["current", "next", "confirm"].find((k) => e[k]);
    if (first) return focusById(`pw-${first}`);
    setBusy(true);
    try {
      await changePassword(form);
      toast.success("Password changed successfully.", {
        description: "Other devices signed in to your account were signed out.",
      });
      close();
    } catch (error) {
      if (error instanceof FieldError) {
        setErrors({ [error.field]: error.message });
        focusById(`pw-${error.field}`);
      } else toast.error(errorMessage(error, "Couldn't change your password."));
    } finally {
      setBusy(false);
    }
  }
  const bar = ["bg-destructive", "bg-destructive", "bg-warning", "bg-primary", "bg-success"][
    strength.score
  ];
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && close()}>
      <DialogContent className="rounded-xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Change password</DialogTitle>
          <DialogDescription>
            Choose a new password for signing in. Other devices will be signed out.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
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
              <div className="grid flex-1 grid-cols-4 gap-1">
                {[1, 2, 3, 4].map((i) => (
                  <span
                    key={i}
                    className={cn("h-1.5 rounded-full", i <= strength.score ? bar : "bg-muted")}
                  />
                ))}
              </div>
              <span className="w-14 text-right text-xs font-medium">{strength.label}</span>
            </div>
            <ul className="mt-2 grid grid-cols-2 gap-1 text-xs">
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
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Change password
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// --- Section ----------------------------------------------------------------------------

export function SecuritySection({ p }: { p: AdminProfile }) {
  const m = useProfileMutations();
  const [pwOpen, setPwOpen] = useState(false);
  const [revoking, setRevoking] = useState<AdminProfile["sessions"][number] | null>(null);
  const [revokingAll, setRevokingAll] = useState(false);
  const others = p.sessions.filter((s) => !s.current);
  const pwAgeDays = Math.floor(
    (Date.now() - new Date(p.lastPasswordChangeAt).getTime()) / 86_400_000,
  );
  const label = (s: { browser: string; os: string }) =>
    s.os ? `${s.browser} on ${s.os}` : s.browser;

  return (
    <SectionCard
      id="security"
      icon={<ShieldCheck className="size-4" />}
      title="Security"
      description="Your password, the devices signed in to your account and recent sign-ins."
    >
      <div className="space-y-6">
        <div className="flex flex-col gap-3 rounded-lg border border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted">
              <KeyRound className="size-5" />
            </span>
            <div>
              <p className="text-sm font-semibold">Password</p>
              <p className="text-xs text-muted-foreground">
                {p.passwordChangeKnown
                  ? `Last changed ${ago(p.lastPasswordChangeAt).toLowerCase()} (${longDate(p.lastPasswordChangeAt)})${pwAgeDays > 90 ? " · consider changing it" : ""}`
                  : "Not changed since your account was created."}
              </p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => setPwOpen(true)}>
            Change password
          </Button>
        </div>

        <MfaSettings />

        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold">Active sessions</h3>
              <p className="text-xs text-muted-foreground">
                Devices signed in to your account. A session ends after{" "}
                {p.sessionPolicy.lifetimeHours} hours ({p.sessionPolicy.rememberDays} days with
                “Keep me signed in”).
              </p>
            </div>
            {others.length ? (
              <Button variant="outline" size="sm" onClick={() => setRevokingAll(true)}>
                <LogOut className="size-3.5" />
                Sign out other sessions
              </Button>
            ) : null}
          </div>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {p.sessions.map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-4 py-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                  {s.kind === "mobile" ? (
                    <Smartphone className="size-4" />
                  ) : (
                    <Laptop className="size-4" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {label(s)}
                    {s.current ? <ToneBadge label="This device" tone="success" /> : null}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {s.device} · Signed in {dateTime(s.signedInAt)} ·{" "}
                    {s.current ? "Active now" : `Last active ${ago(s.lastActiveAt).toLowerCase()}`}
                  </p>
                </div>
                {!s.current ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() => setRevoking(s)}
                    aria-label={`Sign out ${label(s)}`}
                  >
                    Sign out
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h3 className="text-sm font-semibold">Recent sign-ins</h3>
          <p className="mb-3 text-xs text-muted-foreground">
            Including wrong passwords. Tell a Super Admin if you don't recognise one.
          </p>
          {p.logins.length ? (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {p.logins.map((l) => (
                <li key={l.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  {l.success ? (
                    <CheckCircle2 className="size-4 shrink-0 text-success" />
                  ) : (
                    <XCircle className="size-4 shrink-0 text-destructive" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{l.device}</span>
                    <span
                      className={cn(
                        "block text-xs",
                        l.success ? "text-muted-foreground" : "text-destructive",
                      )}
                    >
                      {l.note}
                    </span>
                  </span>
                  <time dateTime={l.at} className="shrink-0 text-xs text-muted-foreground">
                    {dateTime(l.at)}
                  </time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No sign-ins recorded yet.</p>
          )}
        </div>
      </div>

      <PasswordDialog open={pwOpen} onClose={() => setPwOpen(false)} />
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(o) => !o && setRevoking(null)}
        title="Sign out this session?"
        description={revoking ? `${label(revoking)} will need to sign in again.` : ""}
        confirmLabel="Sign out"
        destructive
        onConfirm={async () => {
          try {
            await m.revokeSession(revoking!.id);
            toast.success("Session signed out.");
          } catch (e) {
            toast.error(errorMessage(e, "Couldn't sign out that session."));
          }
        }}
      />
      <ConfirmDialog
        open={revokingAll}
        onOpenChange={setRevokingAll}
        title="Sign out of all other sessions?"
        description={`${others.length} other ${others.length === 1 ? "device" : "devices"} will be signed out. You'll stay signed in here.`}
        confirmLabel="Sign out others"
        destructive
        onConfirm={async () => {
          try {
            const n = await m.revokeOtherSessions();
            toast.success(`Signed out of ${n} other ${n === 1 ? "session" : "sessions"}.`);
          } catch (e) {
            toast.error(errorMessage(e, "Couldn't sign out those sessions."));
          }
        }}
      />
    </SectionCard>
  );
}
