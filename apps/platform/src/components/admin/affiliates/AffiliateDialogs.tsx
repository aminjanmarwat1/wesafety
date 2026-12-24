import { useState, type ReactNode } from "react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { ChoiceChips } from "../common/FormBits";

function ErrorText({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p
      id={id}
      role="alert"
      className="flex items-center gap-1.5 text-xs font-medium text-destructive"
    >
      <AlertCircle className="size-3.5 shrink-0" />
      {children}
    </p>
  );
}

/** Resets local state whenever the dialog opens for a different target. */
function useResetOn(key: string | null, reset: () => void) {
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  if (key !== openedFor) {
    setOpenedFor(key);
    reset();
  }
}

// --- Reject / suspend ----------------------------------------------------------------

export function ReasonDialog({
  target,
  title,
  description,
  reasons,
  confirmLabel,
  onClose,
  onConfirm,
}: {
  target: { id: string; name: string } | null;
  title: string;
  description: string;
  reasons: string[];
  confirmLabel: string;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useResetOn(target?.id ?? null, () => {
    setReason("");
    setDetails("");
    setError(null);
  });

  async function submit() {
    if (!reason) return setError("Choose a reason.");
    if (reason === "Other" && details.trim().length < 5)
      return setError("Add a short explanation.");
    setBusy(true);
    try {
      await onConfirm(
        reason === "Other"
          ? details.trim()
          : details.trim()
            ? `${reason} (${details.trim()})`
            : reason,
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="rounded-xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="affiliate-reason">Reason</Label>
            <Select
              value={reason}
              onValueChange={(value) => {
                setReason(value);
                setError(null);
              }}
            >
              <SelectTrigger
                id="affiliate-reason"
                className={cn("h-10", error && !reason && "border-destructive")}
                aria-invalid={Boolean(error && !reason)}
              >
                <SelectValue placeholder="Select a reason" />
              </SelectTrigger>
              <SelectContent>
                {reasons.map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="affiliate-reason-details">
              Details{" "}
              {reason === "Other" ? <span className="text-destructive">*</span> : "(optional)"}
            </Label>
            <Textarea
              id="affiliate-reason-details"
              rows={3}
              maxLength={300}
              value={details}
              onChange={(e) => {
                setDetails(e.target.value);
                setError(null);
              }}
              placeholder="Kept on their record and shown to the affiliate."
            />
          </div>
          {error ? <ErrorText id="affiliate-reason-error">{error}</ErrorText> : null}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// --- Commission rate -----------------------------------------------------------------

function parseRate(value: string) {
  const rate = Number(value);
  return value.trim() === "" || Number.isNaN(rate) ? null : rate;
}

/** maxRate is the server's limit for this user, when known; the server enforces it either way. */
export function RateDialog({
  target,
  maxRate,
  onClose,
  onConfirm,
}: {
  target: { id: string; name: string; rate: number | null } | null;
  maxRate?: number | undefined;
  onClose: () => void;
  onConfirm: (rate: number | null) => Promise<void>;
}) {
  const [mode, setMode] = useState<"course" | "custom">("course");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useResetOn(target?.id ?? null, () => {
    setMode(target?.rate === null || !target ? "course" : "custom");
    setValue(target?.rate === null || !target ? "" : String(target.rate));
    setError(null);
  });

  async function submit() {
    let rate: number | null = null;
    if (mode === "custom") {
      rate = parseRate(value);
      if (rate === null) return setError("Enter a commission rate.");
      if (rate < 0 || rate > 100) return setError("Enter a rate between 0 and 100%.");
      if (maxRate !== undefined && rate > maxRate)
        return setError(`Rates above ${maxRate}% need a Super Admin.`);
    }
    setBusy(true);
    try {
      await onConfirm(rate);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't update the rate.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="rounded-xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Commission rate</DialogTitle>
          <DialogDescription>
            Applies to {target?.name}'s future sales only — commissions already earned keep their
            rate.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <ChoiceChips<"course" | "custom">
            id="rate-mode"
            label="Rate"
            value={mode}
            onChange={(next) => {
              setMode(next);
              setError(null);
            }}
            options={[
              {
                value: "course",
                label: "Course rates",
                description: "Each course's own commission rate",
              },
              {
                value: "custom",
                label: "Custom rate",
                description:
                  maxRate === undefined
                    ? "One rate on every course"
                    : `Up to ${maxRate}% on every course`,
              },
            ]}
          />
          {mode === "custom" ? (
            <div className="space-y-1.5">
              <Label htmlFor="rate-value">Custom rate (%)</Label>
              <div className="relative w-40">
                <Input
                  id="rate-value"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={maxRate ?? 100}
                  step={0.5}
                  value={value}
                  onChange={(e) => {
                    setValue(e.target.value);
                    setError(null);
                  }}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? "rate-value-error" : undefined}
                  className={cn("h-10 pr-8", error && "border-destructive")}
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                  %
                </span>
              </div>
            </div>
          ) : null}
          {error ? <ErrorText id="rate-value-error">{error}</ErrorText> : null}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Save rate
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
