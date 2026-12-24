import { useEffect, useState, type FormEvent } from "react";
import { KeyRound, Loader2, MailCheck } from "lucide-react";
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
import { Label } from "@/components/ui/label";
import { authApi } from "@/api/auth";
import { errorMessage } from "@/api/client";
import { usePublicSettings } from "@/hooks/useAccountSettings";

/**
 * "Forgot password?" on the sign-in pages. When email is on, it asks for the address and always
 * shows the same confirmation (it never says whether an account exists). When email is off it says
 * so instead of pretending to send anything.
 */
export function ForgotPasswordDialog({
  open,
  onOpenChange,
  initialEmail = "",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialEmail?: string;
}) {
  const available = usePublicSettings().data?.passwordResetAvailable === true;
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Each time the dialog opens: a fresh form, starting from what was typed on the sign-in form.
  // (Reset on open, not on close — resetting while closing would put the form back under the
  // click that closed it.)
  useEffect(() => {
    if (!open) return;
    setEmail(initialEmail);
    setSent(null);
    setError(null);
  }, [open, initialEmail]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Enter the email address you sign in with.");
      return;
    }
    setBusy(true);
    try {
      const r = await authApi.forgotPassword(email.trim());
      setSent(r.message);
    } catch (err) {
      setError(errorMessage(err, "Something went wrong. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const close = (o: boolean) => onOpenChange(o);

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <span className="mb-1 grid size-10 place-items-center rounded-xl bg-primary-soft text-primary">
            {sent ? <MailCheck className="size-5" /> : <KeyRound className="size-5" />}
          </span>
          <DialogTitle>{sent ? "Check your email" : "Forgot your password?"}</DialogTitle>
          <DialogDescription>
            {sent
              ? sent
              : available
                ? "Enter the email you sign in with and we'll send you a link to choose a new password."
                : "Password reset by email isn't available right now. Please ask your administrator to reset your password."}
          </DialogDescription>
        </DialogHeader>
        {!sent && available ? (
          <form id="forgot-form" onSubmit={(e) => void submit(e)} className="space-y-2" noValidate>
            <Label htmlFor="forgot-email">Email address</Label>
            <Input
              id="forgot-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "forgot-email-error" : undefined}
            />
            {error ? (
              <p
                id="forgot-email-error"
                role="alert"
                className="text-xs font-medium text-destructive"
              >
                {error}
              </p>
            ) : null}
          </form>
        ) : null}
        <DialogFooter>
          {!sent && available ? (
            <Button
              key="send"
              type="submit"
              form="forgot-form"
              disabled={busy}
              className="w-full sm:w-auto"
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              Send reset link
            </Button>
          ) : (
            <Button
              key="close"
              type="button"
              onClick={() => close(false)}
              className="w-full sm:w-auto"
            >
              {sent ? "Back to sign in" : "Got it"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
