import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Banknote, Building2, Loader2, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { ApiError } from "@/api/client";
import type { PayoutMethod, PayoutOptions, PayoutRequestInput } from "@/api/payouts";
import { usePayoutMutations, usePayoutOptions } from "@/hooks/usePayouts";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { FormField } from "../../admin/common/FormBits";
import { focusById, inputA11y } from "../../admin/common/formUtils";

type Errors = Record<string, string | undefined>;

const METHOD_ICON: Record<PayoutMethod, typeof Banknote> = {
  bank_transfer: Building2,
  easypaisa: Smartphone,
  jazzcash: Smartphone,
};

/** API field → input id. */
const FIELD_ID: Record<string, string> = {
  amount: "payout-amount",
  notes: "payout-notes",
  "payout.method": "payout-method-bank_transfer",
  "payout.bank": "payout-bank",
  "payout.accountTitle": "payout-account-title",
  "payout.account": "payout-account",
};

const money = (n: number) =>
  formatCurrency(n, { decimals: Math.round(Math.abs(n) * 100) % 100 !== 0 });

function PayoutForm({ options, onClose }: { options: PayoutOptions; onClose: () => void }) {
  const navigate = useNavigate();
  const { request } = usePayoutMutations();
  const e = options.eligibility!;
  const saved = e.payoutDetails;
  // One key per form: a double-submit returns the first request instead of reserving twice.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [editing, setEditing] = useState(saved === null);
  const [method, setMethod] = useState<PayoutMethod>(saved?.method ?? "bank_transfer");
  const [bank, setBank] = useState(saved?.bank ?? "");
  const [accountTitle, setAccountTitle] = useState(saved?.accountTitle ?? "");
  const [account, setAccount] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  const value = Number(amount.replace(/,/g, ""));
  const blocked = !e.eligible;
  const clear = (k: string) => setErrors((x) => ({ ...x, [k]: undefined }));

  function validate(): Errors {
    const found: Errors = {};
    const raw = amount.replace(/,/g, "").trim();
    if (!/^\d{1,10}(\.\d{1,2})?$/.test(raw))
      found["amount"] = "Enter an amount in PKR (up to 2 decimal places).";
    else if (value < e.minimum) found["amount"] = `The minimum payout is ${money(e.minimum)}.`;
    else if (value > e.available)
      found["amount"] = `You only have ${money(e.available)} available.`;
    else if (value > options.maximum)
      found["amount"] = `A single payout can't be more than ${money(options.maximum)}.`;
    if (editing) {
      if (!accountTitle.trim())
        found["payout.accountTitle"] = "Enter the full name on the account.";
      if (method === "bank_transfer" && !bank.trim()) found["payout.bank"] = "Enter the bank name.";
      if (!account.trim())
        found["payout.account"] =
          method === "bank_transfer"
            ? "Enter your IBAN or account number."
            : "Enter the mobile wallet number, e.g. 03001234567.";
    }
    return found;
  }

  async function submit() {
    const found = validate();
    setErrors(found);
    const first = Object.keys(found).find((k) => found[k]);
    if (first) return focusById(FIELD_ID[first] ?? "payout-amount");
    setBusy(true);
    try {
      const input: PayoutRequestInput = {
        amount: amount.replace(/,/g, "").trim(),
        idempotencyKey,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        ...(editing
          ? {
              payout: {
                method,
                accountTitle: accountTitle.trim(),
                account: account.trim(),
                ...(method === "bank_transfer" ? { bank: bank.trim() } : {}),
              },
            }
          : {}),
      };
      const r = await request(input);
      const p = r.payout.payout;
      toast.success(
        r.duplicate ? "This payout request was already submitted." : "Payout requested.",
        {
          description: `${p.id} · ${money(p.amount)} to ${p.methodLabel}. The amount is reserved until it's paid.`,
          action: {
            label: "View",
            onClick: () => void navigate({ to: "/affiliate/payouts", search: { p: p.id } }),
          },
        },
      );
      onClose();
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.errors).length) {
        setErrors(error.errors);
        const field = Object.keys(error.errors)[0]!;
        if (field.startsWith("payout.")) setEditing(true);
        focusById(FIELD_ID[field] ?? "payout-amount");
      } else
        toast.error(
          error instanceof ApiError && error.message
            ? error.message
            : "Couldn't submit the payout request. Try again.",
        );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      noValidate
      onSubmit={(ev) => {
        ev.preventDefault();
        void submit();
      }}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
        <dl className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-primary/20 bg-primary-soft/50 px-4 py-3">
            <dt className="text-xs text-muted-foreground">Available Balance</dt>
            <dd className="tabular mt-0.5 text-lg font-semibold text-primary">
              {money(e.available)}
            </dd>
          </div>
          <div className="rounded-xl border border-border bg-surface/60 px-4 py-3">
            <dt className="text-xs text-muted-foreground">Minimum Payout</dt>
            <dd className="tabular mt-0.5 text-lg font-semibold">{money(e.minimum)}</dd>
          </div>
        </dl>

        {blocked ? (
          <div
            role="status"
            className="rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-sm"
          >
            <p className="font-medium">You can't request a payout right now.</p>
            <ul className="mt-1 list-disc pl-4 text-xs">
              {e.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <FormField
          id="payout-amount"
          label="Requested Amount (PKR)"
          required
          error={errors["amount"]}
          hint={blocked ? null : `Between ${money(e.minimum)} and ${money(e.maximum)}.`}
        >
          <div className="flex gap-2">
            <Input
              {...inputA11y("payout-amount", errors["amount"])}
              inputMode="decimal"
              placeholder="e.g. 50000"
              value={amount}
              disabled={blocked}
              onChange={(ev) => {
                setAmount(ev.target.value.replace(/[^\d.,]/g, ""));
                clear("amount");
              }}
            />
            <Button
              type="button"
              variant="outline"
              className="h-10 shrink-0"
              disabled={blocked}
              onClick={() => {
                setAmount(String(e.maximum));
                clear("amount");
              }}
            >
              Max
            </Button>
          </div>
        </FormField>

        <section
          aria-labelledby="payout-details-title"
          className="space-y-4 rounded-xl border border-border bg-surface/40 p-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 id="payout-details-title" className="text-sm font-semibold">
                Pay to
              </h3>
              <p className="text-xs text-muted-foreground">
                {editing
                  ? "New details are saved to your profile for next time."
                  : "Your saved payout details."}
              </p>
            </div>
            {saved && !blocked ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 text-xs"
                onClick={() => {
                  setEditing((v) => !v);
                  setErrors({});
                }}
              >
                {editing ? "Use saved details" : "Change"}
              </Button>
            ) : null}
          </div>

          {!editing && saved ? (
            <div className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-sm">
              {(() => {
                const Icon = METHOD_ICON[saved.method];
                return (
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
                    <Icon className="size-4" />
                  </span>
                );
              })()}
              <span className="min-w-0 flex-1">
                <span className="block font-medium">
                  {saved.methodLabel}
                  {saved.bank ? ` · ${saved.bank}` : ""}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {saved.accountTitle} · <span className="font-mono">{saved.account}</span>
                </span>
              </span>
              <span className="shrink-0 text-right text-[11px] text-muted-foreground">
                {saved.processingTime}
              </span>
            </div>
          ) : (
            <>
              <fieldset className="space-y-2" disabled={blocked}>
                <legend className="mb-1.5 text-xs font-medium">
                  Payment Method <span className="text-destructive">*</span>
                </legend>
                {options.methods.map((m) => {
                  const Icon = METHOD_ICON[m.key];
                  const active = method === m.key;
                  return (
                    <label
                      key={m.key}
                      className={cn(
                        "flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                        active
                          ? "border-primary/40 bg-primary-soft/60"
                          : "border-border hover:bg-surface",
                      )}
                    >
                      <input
                        id={`payout-method-${m.key}`}
                        type="radio"
                        name="payout-method"
                        value={m.key}
                        checked={active}
                        onChange={() => {
                          setMethod(m.key);
                          setErrors({});
                        }}
                        className="sr-only"
                      />
                      <span
                        className={cn(
                          "grid size-8 shrink-0 place-items-center rounded-lg",
                          active
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1 font-medium">{m.label}</span>
                      <span className="shrink-0 text-right text-[11px] text-muted-foreground">
                        {m.processingTime}
                      </span>
                    </label>
                  );
                })}
              </fieldset>
              {method === "bank_transfer" ? (
                <FormField id="payout-bank" label="Bank" required error={errors["payout.bank"]}>
                  <Input
                    {...inputA11y("payout-bank", errors["payout.bank"])}
                    value={bank}
                    maxLength={80}
                    placeholder="e.g. Meezan Bank"
                    disabled={blocked}
                    onChange={(ev) => {
                      setBank(ev.target.value);
                      clear("payout.bank");
                    }}
                  />
                </FormField>
              ) : null}
              <FormField
                id="payout-account-title"
                label="Account title"
                required
                error={errors["payout.accountTitle"]}
              >
                <Input
                  {...inputA11y("payout-account-title", errors["payout.accountTitle"])}
                  value={accountTitle}
                  maxLength={120}
                  placeholder="Full name on the account"
                  disabled={blocked}
                  onChange={(ev) => {
                    setAccountTitle(ev.target.value);
                    clear("payout.accountTitle");
                  }}
                />
              </FormField>
              <FormField
                id="payout-account"
                label={
                  method === "bank_transfer" ? "IBAN / account number" : "Mobile wallet number"
                }
                required
                error={errors["payout.account"]}
                hint={
                  method === "bank_transfer" ? "e.g. PK36SCBL0000001123456702" : "e.g. 03001234567"
                }
              >
                <Input
                  {...inputA11y("payout-account", errors["payout.account"])}
                  value={account}
                  maxLength={40}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={blocked}
                  className={cn(
                    inputA11y("payout-account", errors["payout.account"]).className,
                    "font-mono tracking-wide",
                  )}
                  onChange={(ev) => {
                    setAccount(ev.target.value);
                    clear("payout.account");
                  }}
                />
              </FormField>
            </>
          )}
        </section>

        <FormField id="payout-notes" label="Note (optional)" error={errors["notes"]}>
          <Textarea
            id="payout-notes"
            rows={2}
            maxLength={500}
            value={notes}
            disabled={blocked}
            placeholder="Anything the finance team should know."
            onChange={(ev) => {
              setNotes(ev.target.value);
              clear("notes");
            }}
          />
        </FormField>

        <p className="text-xs text-muted-foreground">
          The amount is reserved from your available balance as soon as you submit. If the request
          is rejected, cancelled or the transfer fails, it goes straight back.
        </p>
      </div>

      <div className="flex flex-col-reverse gap-2 border-t border-border px-6 py-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || blocked}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Banknote className="size-4" />}
          Submit Request
        </Button>
      </div>
    </form>
  );
}

/** Request a payout from the wallet — used on the Payouts and Wallet pages. */
export function RequestPayoutDrawer({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const q = usePayoutOptions(open);
  // Start with a fresh form (and a fresh request key) every time the drawer opens.
  const [formKey, setFormKey] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setFormKey((k) => k + 1);
      q.refetch();
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-background p-0 sm:max-w-md">
        <div className="border-b border-border px-6 py-5 pr-12">
          <SheetTitle>Request payout</SheetTitle>
          <SheetDescription>
            Withdraw from your wallet to a bank account or mobile wallet.
          </SheetDescription>
        </div>
        {q.error ? (
          <div className="p-6">
            <ErrorState onRetry={q.refetch} />
          </div>
        ) : q.loading || q.fetching || !q.data?.eligibility ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <div className="grid grid-cols-2 gap-3">
              <Skeleton className="h-16 rounded-xl" />
              <Skeleton className="h-16 rounded-xl" />
            </div>
            <Skeleton className="h-10" />
            <Skeleton className="h-40" />
          </div>
        ) : (
          <PayoutForm key={formKey} options={q.data} onClose={() => onOpenChange(false)} />
        )}
      </SheetContent>
    </Sheet>
  );
}
