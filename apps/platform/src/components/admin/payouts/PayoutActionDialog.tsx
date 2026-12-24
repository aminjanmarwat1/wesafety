import { useState } from "react";
import { Info, Loader2 } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/api/client";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { FormField } from "../common/FormBits";
import { focusById, inputA11y } from "../common/formUtils";

export type ConfirmAction = "review" | "approve" | "process" | "complete";

export interface PayoutTarget {
  id: string;
  amount: number;
  methodLabel: string;
  account: string | null;
  affiliate: { name: string };
}

const COPY: Record<
  ConfirmAction,
  { title: string; description: string; confirm: string; notice?: string }
> = {
  review: {
    title: "Start reviewing this payout?",
    description: "It moves to Under Review so others know you're checking it.",
    confirm: "Start review",
  },
  approve: {
    title: "Approve this payout?",
    description:
      "Check the amount and payment details. The amount stays reserved in the wallet until it's paid.",
    confirm: "Approve payout",
  },
  process: {
    title: "Send for payment?",
    description: "Use this when the payment has been handed to the bank or wallet provider.",
    confirm: "Mark processing",
  },
  complete: {
    title: "Mark as paid?",
    description:
      "Confirm the money has reached the affiliate. The reserved amount is recorded as paid out.",
    confirm: "Mark paid",
    notice: "This can't be undone.",
  },
};

export function PayoutActionDialog({
  action,
  target,
  onClose,
  onConfirm,
}: {
  action: ConfirmAction | null;
  target: PayoutTarget | null;
  onClose: () => void;
  onConfirm: (action: ConfirmAction, value: string) => Promise<void>;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const key = action && target ? `${action}-${target.id}` : null;
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  if (key !== openedFor) {
    setOpenedFor(key);
    setError(null);
    setValue("");
  }
  const open = action !== null && target !== null;
  const copy = action ? COPY[action] : null;
  const fieldId =
    action === "complete"
      ? "payout-reference"
      : action === "process"
        ? "payout-batch"
        : "payout-note";

  async function submit() {
    if (!action) return;
    if (action === "complete" && !value.trim()) {
      setError("Enter the bank or wallet transaction reference.");
      return focusById(fieldId);
    }
    setBusy(true);
    try {
      await onConfirm(action, value.trim());
      onClose();
    } catch (err) {
      const field = err instanceof ApiError ? err.firstField : null;
      setError(
        field?.[1] ?? (err instanceof Error ? err.message : "Something went wrong. Try again."),
      );
      if (field) focusById(fieldId);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="rounded-xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{copy?.title}</DialogTitle>
          <DialogDescription>{copy?.description}</DialogDescription>
        </DialogHeader>
        {target ? (
          <dl className="space-y-1.5 rounded-lg border border-border bg-surface/60 px-3 py-2.5 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Payout</dt>
              <dd className="font-mono text-xs font-semibold">{target.id}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Affiliate</dt>
              <dd className="truncate font-medium">{target.affiliate.name}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Pay to</dt>
              <dd className="truncate text-right">
                {target.methodLabel}
                {target.account ? ` · ${target.account}` : ""}
              </dd>
            </div>
            <div className="flex justify-between gap-3 border-t border-border pt-1.5">
              <dt className="text-muted-foreground">Amount</dt>
              <dd className="tabular text-base font-semibold">{formatCurrency(target.amount)}</dd>
            </div>
          </dl>
        ) : null}
        {action === "approve" ? (
          <FormField id="payout-note" label="Note (optional)" error={error ?? undefined}>
            <Textarea
              id="payout-note"
              rows={2}
              maxLength={500}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
              placeholder="e.g. Balance and bank details verified."
            />
          </FormField>
        ) : action === "process" ? (
          <FormField
            id="payout-batch"
            label="Payment batch (optional)"
            error={error ?? undefined}
            hint="The bank file or batch this payment went out in."
          >
            <Input
              {...inputA11y("payout-batch", error ?? undefined)}
              value={value}
              maxLength={80}
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
              placeholder="BATCH-202610-01"
              className={cn(
                inputA11y(fieldId, error ?? undefined).className,
                "font-mono uppercase",
              )}
            />
          </FormField>
        ) : action === "complete" ? (
          <FormField
            id="payout-reference"
            label="Transaction reference"
            required
            error={error ?? undefined}
            hint="From the bank or wallet provider's confirmation."
          >
            <Input
              {...inputA11y("payout-reference", error ?? undefined)}
              value={value}
              maxLength={80}
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
              placeholder="TRF-123456789"
              className={cn(
                inputA11y(fieldId, error ?? undefined).className,
                "font-mono uppercase",
              )}
            />
          </FormField>
        ) : error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        {copy?.notice ? (
          <p className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            {copy.notice}
          </p>
        ) : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {copy?.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
