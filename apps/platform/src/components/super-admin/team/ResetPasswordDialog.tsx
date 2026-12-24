import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Copy, KeyRound, Loader2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { authApi, DEFAULT_PASSWORD_POLICY, passwordChecks } from "@/api/auth";
import { errorMessage } from "@/api/client";
import { generateTemporaryPassword, TeamFieldError, type TeamMember } from "@/api/team";
import { useTeamActions } from "@/hooks/useTeam";
import { PasswordInput } from "../../auth/PasswordInput";

/**
 * Reset a member's password: the Super Admin sets (or generates) a temporary password,
 * the API stores only its hash, signs the member out everywhere and requires a new
 * password at their next sign-in. No email is sent and the API never returns a password.
 */
export function ResetPasswordDialog({
  member,
  onClose,
}: {
  member: TeamMember | null;
  onClose: () => void;
}) {
  const { resetPassword } = useTeamActions();
  const policy =
    useQuery({
      queryKey: ["auth", "password-policy"],
      queryFn: authApi.passwordPolicy,
      staleTime: Infinity,
    }).data ?? DEFAULT_PASSWORD_POLICY;
  const [temp, setTemp] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [done, setDone] = useState<{ email: string; sessionsRevoked: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const checks = passwordChecks(temp, policy);
  const busy = resetPassword.isPending;

  const close = () => {
    setTemp("");
    setError(undefined);
    setDone(null);
    setCopied(false);
    onClose();
  };

  async function submit() {
    if (!member) return;
    if (!temp) return setError("Set a temporary password.");
    if (checks.some((c) => !c.ok))
      return setError("The temporary password needs to meet all the requirements below.");
    try {
      const r = await resetPassword.mutateAsync({ id: member.id, temporaryPassword: temp });
      setDone({ email: r.email, sessionsRevoked: r.sessionsRevoked });
    } catch (e) {
      if (e instanceof TeamFieldError) setError(e.message);
      else toast.error(errorMessage(e, "Couldn't reset the password. Try again."));
    }
  }

  return (
    <Dialog open={member !== null} onOpenChange={(o) => !o && !busy && close()}>
      <DialogContent className="sm:max-w-md">
        {member && !done ? (
          <form
            noValidate
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <DialogHeader>
              <DialogTitle>Reset password?</DialogTitle>
              <DialogDescription>
                {member.name} will be signed out everywhere and must choose a new password the next
                time they sign in. Their current password stops working straight away.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <PasswordInput
                    id="reset-temp"
                    label="Temporary password"
                    autoComplete="new-password"
                    placeholder="Set a temporary password"
                    value={temp}
                    disabled={busy}
                    onChange={(e) => {
                      setTemp(e.target.value);
                      setError(undefined);
                    }}
                    error={error}
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11"
                  disabled={busy}
                  onClick={() => {
                    setTemp(generateTemporaryPassword());
                    setError(undefined);
                  }}
                >
                  <Wand2 className="size-4" />
                  Generate
                </Button>
              </div>
              <ul className="grid gap-1 text-xs sm:grid-cols-2" aria-label="Password requirements">
                {checks.map((c) => (
                  <li key={c.id} className={c.ok ? "text-success" : "text-muted-foreground"}>
                    {c.ok ? "✓" : "○"} {c.label}
                  </li>
                ))}
              </ul>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <KeyRound className="size-4" />
                )}
                Reset password
              </Button>
            </DialogFooter>
          </form>
        ) : null}
        {member && done ? (
          <>
            <DialogHeader>
              <span className="mb-1 grid size-10 place-items-center rounded-full bg-success-soft text-success">
                <Check className="size-5" />
              </span>
              <DialogTitle>Password reset</DialogTitle>
              <DialogDescription>
                Share the temporary password with {member.name.split(" ")[0]} securely — no email
                was sent to {done.email}. They'll have to choose a new password when they sign in.
                {done.sessionsRevoked
                  ? ` ${done.sessionsRevoked} active session${done.sessionsRevoked === 1 ? " was" : "s were"} signed out.`
                  : ""}
              </DialogDescription>
            </DialogHeader>
            <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-primary/40 bg-primary-soft/40 px-4 py-3">
              <span className="break-all font-mono text-base font-semibold tracking-wider text-primary">
                {temp}
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(temp);
                    setCopied(true);
                  } catch {
                    toast.error("Couldn't copy — select it and press Ctrl+C.");
                  }
                }}
              >
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            <DialogFooter>
              <Button onClick={close}>Done</Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
