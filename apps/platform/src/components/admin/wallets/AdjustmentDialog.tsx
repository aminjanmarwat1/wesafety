import { useState } from "react";
import { Info, Loader2 } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/api/client";
import type { WalletTxnDirection } from "@/api/wallet";
import { useWalletMutations } from "@/hooks/useWallet";
import { cn } from "@/lib/utils";
import { ChoiceChips, FormField } from "../common/FormBits";
import { focusById, inputA11y } from "../common/formUtils";
import { money } from "./walletMeta";

type Errors = Partial<Record<"amount" | "reason" | "notes", string | undefined>>;

export interface AdjustTarget {
  id: string;
  name: string;
  available: number;
  owed: number;
}

/**
 * Super Admin credit/debit. The preview is only a hint — the backend validates the amount and
 * computes the resulting balances, totals and transaction id.
 */
export function AdjustmentDialog({
  wallet,
  reasons,
  max,
  onClose,
}: {
  wallet: AdjustTarget | null;
  reasons: Record<WalletTxnDirection, string[]>;
  max: number;
  onClose: () => void;
}) {
  const { adjust } = useWalletMutations();
  const [direction, setDirection] = useState<WalletTxnDirection>("credit");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  const [requestKey, setRequestKey] = useState("");
  if ((wallet?.id ?? null) !== openedFor) {
    setOpenedFor(wallet?.id ?? null);
    setDirection("credit");
    setAmount("");
    setReason("");
    setNotes("");
    setErrors({});
    setRequestKey(wallet ? crypto.randomUUID() : "");
  }
  const raw = amount.replace(/,/g, "").trim();
  const valid = /^\d{1,10}(\.\d{1,2})?$/.test(raw);
  const value = valid ? Number(raw) : 0;
  const available = wallet?.available ?? 0;
  const owed = wallet?.owed ?? 0;
  const recovered = direction === "credit" ? Math.min(value, owed) : 0;
  const after = direction === "credit" ? available + value - recovered : available - value;
  const clear = (k: keyof Errors) => setErrors((e) => (e[k] ? { ...e, [k]: undefined } : e));

  async function submit() {
    if (!wallet) return;
    const found: Errors = {};
    if (!valid || value <= 0) found.amount = "Enter an amount in PKR (up to 2 decimal places).";
    else if (value > max) found.amount = `A single adjustment can't be more than ${money(max)}.`;
    else if (direction === "debit" && value > available)
      found.amount = `A debit can't be more than the available balance (${money(available)}).`;
    if (!reason) found.reason = "Choose a reason.";
    if (notes.trim().length < 5) found.notes = "Explain the adjustment in a few words.";
    setErrors(found);
    const first = (["amount", "reason", "notes"] as const).find((k) => found[k]);
    if (first) return focusById(`adj-${first}`);
    setBusy(true);
    try {
      const result = await adjust(wallet.id, {
        direction,
        amount: raw,
        reason,
        notes: notes.trim(),
        idempotencyKey: requestKey,
      });
      toast.success(
        result.duplicate
          ? `This adjustment was already recorded (${result.transaction.id}).`
          : `${direction === "credit" ? "Credited" : "Debited"} ${money(result.transaction.amount)} ${direction === "credit" ? "to" : "from"} ${wallet.name}'s wallet.`,
        {
          description: `${result.transaction.id} · available now ${money(result.wallet.available)}`,
        },
      );
      onClose();
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.errors).length) {
        const fieldErrors: Errors = {};
        for (const [k, v] of Object.entries(error.errors)) {
          if (k === "amount" || k === "reason" || k === "notes") fieldErrors[k] = v;
        }
        if (Object.keys(fieldErrors).length) {
          setErrors(fieldErrors);
          focusById(`adj-${Object.keys(fieldErrors)[0]}`);
        } else toast.error(error.message);
      } else toast.error(error instanceof Error ? error.message : "Couldn't save the adjustment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={wallet !== null} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="rounded-xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Adjust wallet</DialogTitle>
          <DialogDescription>
            Manual credit or debit for {wallet?.name}. It becomes a permanent ledger entry with your
            name — it can only be undone by another adjustment.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <ChoiceChips<WalletTxnDirection>
            id="adj-direction"
            label="Type"
            value={direction}
            onChange={(d) => {
              setDirection(d);
              setReason("");
              setErrors({});
            }}
            options={[
              { value: "credit", label: "Credit", description: "Add to the balance" },
              { value: "debit", label: "Debit", description: "Take from the balance" },
            ]}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField id="adj-amount" label="Amount (PKR)" required error={errors.amount}>
              <Input
                {...inputA11y("adj-amount", errors.amount)}
                inputMode="decimal"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  clear("amount");
                }}
                placeholder="2,500"
              />
            </FormField>
            <FormField id="adj-reason" label="Reason" required error={errors.reason}>
              <Select
                value={reason}
                onValueChange={(v) => {
                  if (!v) return;
                  setReason(v);
                  clear("reason");
                }}
              >
                <SelectTrigger
                  id="adj-reason"
                  className={cn("h-10", errors.reason && "border-destructive")}
                  aria-invalid={Boolean(errors.reason)}
                >
                  <SelectValue placeholder="Select a reason" />
                </SelectTrigger>
                <SelectContent>
                  {reasons[direction].map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          </div>
          <FormField
            id="adj-notes"
            label="Notes"
            required
            error={errors.notes}
            hint="Internal — staff see it in the ledger; the affiliate sees only the reason."
          >
            <Textarea
              id="adj-notes"
              rows={2}
              maxLength={500}
              value={notes}
              aria-invalid={Boolean(errors.notes)}
              className={cn(errors.notes && "border-destructive")}
              onChange={(e) => {
                setNotes(e.target.value);
                clear("notes");
              }}
            />
          </FormField>
          <dl
            className="space-y-1.5 rounded-lg border border-border bg-surface/60 px-3 py-2.5 text-sm"
            aria-live="polite"
          >
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Available now</dt>
              <dd className="tabular font-medium">{money(available)}</dd>
            </div>
            {owed > 0 ? (
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Owed from a reversal</dt>
                <dd className="tabular font-medium text-warning-foreground">{money(owed)}</dd>
              </div>
            ) : null}
            <div className="flex justify-between">
              <dt className="text-muted-foreground">After adjustment (estimate)</dt>
              <dd className={cn("tabular font-semibold", after < 0 && "text-destructive")}>
                {money(after)}
              </dd>
            </div>
          </dl>
          {recovered > 0 ? (
            <p className="flex items-start gap-2 rounded-lg bg-info-soft px-3 py-2 text-xs text-info">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              {money(recovered)} of this credit first pays back what the wallet owes.
            </p>
          ) : null}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {direction === "credit" ? "Credit wallet" : "Debit wallet"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
