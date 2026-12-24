import { useState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { EnrollmentRow } from "./enrollmentTypes";
import { CANCEL_ENROLLMENT_REASONS } from "./enrollmentMeta";

export function CancelEnrollmentDialog({
  enrollment,
  onClose,
  onConfirm,
}: {
  enrollment: EnrollmentRow | null;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  if ((enrollment?.id ?? null) !== openedFor) {
    setOpenedFor(enrollment?.id ?? null);
    setReason("");
    setError(null);
  }

  async function submit() {
    if (!reason) {
      setError("Choose a reason.");
      return;
    }
    setBusy(true);
    try {
      await onConfirm(reason);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't cancel the enrollment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={enrollment !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="rounded-xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cancel {enrollment?.id}?</DialogTitle>
          <DialogDescription>
            {enrollment?.studentName} loses access to {enrollment?.courseTitle}. The enrollment and
            its history are kept. Linked orders aren't changed — refunds are handled in Orders.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="cancel-enrollment-reason">Reason</Label>
          <Select
            value={reason}
            onValueChange={(value) => {
              setReason(value);
              setError(null);
            }}
          >
            <SelectTrigger
              id="cancel-enrollment-reason"
              className={cn("h-10", error && "border-destructive")}
              aria-invalid={Boolean(error)}
            >
              <SelectValue placeholder="Select a reason" />
            </SelectTrigger>
            <SelectContent>
              {CANCEL_ENROLLMENT_REASONS.map((r) => (
                <SelectItem key={r} value={r}>
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {error ? (
            <p
              role="alert"
              className="flex items-center gap-1.5 text-xs font-medium text-destructive"
            >
              <AlertCircle className="size-3.5 shrink-0" />
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Keep enrollment
          </Button>
          <Button variant="destructive" onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Cancel enrollment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
