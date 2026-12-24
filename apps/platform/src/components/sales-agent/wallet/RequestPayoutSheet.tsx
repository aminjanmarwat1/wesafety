import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useSalesMutations, useSalesWallet } from "@/hooks/useSalesAgentPortal";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { SalesFieldError, type PayoutMethodId, type WalletSummary } from "@/api/sales";
import { FormField } from "../../admin/common/FormBits";
import { focusById, inputA11y } from "../../admin/common/formUtils";

function RequestForm({
  w,
  onDone,
  onSubmitted,
}: {
  w: WalletSummary;
  onDone: () => void;
  onSubmitted?: ((id: string) => void) | undefined;
}) {
  const { requestPayout } = useSalesMutations();
  const [amount, setAmount] = useState(String(w.available));
  const [method, setMethod] = useState<PayoutMethodId | "">(w.methods[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  const value = Number(amount) || 0;

  async function submit() {
    setBusy(true);
    try {
      const p = await requestPayout({ amount: value, method, note });
      toast.success("Payout request submitted successfully.", {
        description: `${p.id} · ${formatCurrency(p.amount)} to ${p.method.label} (${p.method.detail}) · under review`,
        ...(onSubmitted ? { action: { label: "View", onClick: () => onSubmitted(p.id) } } : {}),
      });
      onDone();
    } catch (error) {
      if (error instanceof SalesFieldError) {
        setErrors({ [error.field]: error.message });
        focusById(`payout-${error.field}`);
      } else toast.error("Couldn't submit the request. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
        <section aria-label="Available Balance" className="rounded-xl bg-primary-soft/60 px-4 py-4">
          <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
            Available Balance
          </p>
          <p className="tabular mt-1 text-[1.75rem] font-semibold leading-none tracking-[-0.02em] text-primary">
            {formatCurrency(w.available)}
          </p>
          <p className="mt-1.5 text-xs text-muted-foreground">
            Minimum payout {formatCurrency(w.minimumPayout)} · paid to your registered account
          </p>
        </section>

        {!w.eligible ? (
          <p className="rounded-lg bg-warning-soft px-3 py-2 text-xs">{w.eligibility}</p>
        ) : null}

        <FormField
          id="payout-amount"
          label="Requested Amount (PKR)"
          required
          error={errors["amount"]}
          hint={`Between ${formatCurrency(w.minimumPayout)} and ${formatCurrency(w.available)}`}
        >
          <div className="flex gap-2">
            <Input
              {...inputA11y("payout-amount", errors["amount"])}
              inputMode="numeric"
              value={amount ? Number(amount).toLocaleString("en-US") : ""}
              onChange={(e) => {
                setAmount(e.target.value.replace(/[^\d]/g, "").slice(0, 7));
                setErrors((x) => ({ ...x, amount: undefined }));
              }}
            />
            <Button
              type="button"
              variant="outline"
              className="h-10 shrink-0"
              onClick={() => setAmount(String(w.available))}
            >
              Max
            </Button>
          </div>
        </FormField>

        <div className="space-y-1.5">
          <p id="payout-method-label" className="text-xs font-medium">
            Payment Method <span className="text-destructive">*</span>
          </p>
          <div
            id="payout-method"
            role="radiogroup"
            aria-labelledby="payout-method-label"
            tabIndex={-1}
            className="grid gap-2 outline-none"
          >
            {w.methods.map((m) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={method === m.id}
                onClick={() => {
                  setMethod(m.id);
                  setErrors((x) => ({ ...x, method: undefined }));
                }}
                className={cn(
                  "flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/30",
                  method === m.id
                    ? "border-primary/40 bg-primary-soft"
                    : "border-border hover:bg-surface",
                )}
              >
                <span>
                  <span className="block text-sm font-medium">{m.label}</span>
                  <span className="block text-xs text-muted-foreground">{m.detail}</span>
                </span>
                <span className="text-xs text-muted-foreground">{m.eta}</span>
              </button>
            ))}
          </div>
          {errors["method"] ? (
            <p role="alert" className="text-xs font-medium text-destructive">
              {errors["method"]}
            </p>
          ) : null}
        </div>

        <FormField id="payout-note" label="Note" error={errors["note"]}>
          <Input
            {...inputA11y("payout-note", errors["note"])}
            value={note}
            maxLength={140}
            placeholder="Optional — for your own records"
            onChange={(e) => setNote(e.target.value)}
          />
        </FormField>

        <dl className="rounded-lg border border-border px-4 py-3 text-sm">
          <div className="flex items-center justify-between py-0.5">
            <dt className="text-muted-foreground">You'll receive</dt>
            <dd className="tabular font-semibold">{formatCurrency(value)}</dd>
          </div>
          <div className="flex items-center justify-between py-0.5 text-xs text-muted-foreground">
            <dt>Balance after request</dt>
            <dd className="tabular">{formatCurrency(Math.max(0, w.available - value))}</dd>
          </div>
          {method === "bank" ? (
            <p className="mt-2 text-[11px] text-muted-foreground">
              Your bank may deduct a small inter-bank charge, shown later as an adjustment.
            </p>
          ) : null}
        </dl>
      </div>
      <div className="flex flex-col-reverse gap-2 border-t border-border px-6 py-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onDone} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || !w.eligible}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          Submit Request
        </Button>
      </div>
    </form>
  );
}

/** Right-side drawer for requesting a payout (Wallet and Payouts pages). */
export function RequestPayoutSheet({
  open,
  onClose,
  onSubmitted,
}: {
  open: boolean;
  onClose: () => void;
  /** Called with the new payout ID from the toast's "View" action. */
  onSubmitted?: ((id: string) => void) | undefined;
}) {
  const q = useSalesWallet();
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-card p-0 sm:max-w-md">
        <div className="border-b border-border px-6 py-5 pr-12">
          <SheetTitle>Request payout</SheetTitle>
          <SheetDescription>
            Withdraw from your wallet balance to your bank or JazzCash.
          </SheetDescription>
        </div>
        {!open ? null : q.data ? (
          <RequestForm key={String(open)} w={q.data} onDone={onClose} onSubmitted={onSubmitted} />
        ) : (
          <div className="space-y-4 p-6" aria-busy="true">
            <Skeleton className="h-24" />
            <Skeleton className="h-10" />
            <Skeleton className="h-28" />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
