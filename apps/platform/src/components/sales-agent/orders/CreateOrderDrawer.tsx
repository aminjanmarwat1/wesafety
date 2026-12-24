import { useMemo, useState } from "react";
import { Check, ChevronsUpDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { Textarea } from "@/components/ui/textarea";
import { useSalesMutations, useSalesOrderParties } from "@/hooks/useSalesAgentPortal";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { SalesFieldError, type OrderPartyOption, type PaymentMethod } from "@/api/sales";
import { FormField } from "../../admin/common/FormBits";
import { focusById, inputA11y } from "../../admin/common/formUtils";
import { SelectControl } from "../../admin/settings/SettingsBits";
import { useCourseOptions, useCoursePrice, useSalesTerms } from "../useSalesPreferences";
import { DISCOUNT_PRESETS, PAYMENT_METHODS } from "./orderMeta";

type Received = "paid" | "partial" | "pending";
type Errors = Record<string, string | undefined>;

const digitsOnly = (v: string) => v.replace(/[^\d]/g, "").slice(0, 7);

/** Searchable picker: customers first, then open leads (an order converts them). */
function CustomerPicker({
  value,
  error,
  onChange,
}: {
  value: OrderPartyOption | null;
  error: string | undefined;
  onChange: (p: OrderPartyOption) => void;
}) {
  const parties = useSalesOrderParties(true);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const { customers, leads } = useMemo(() => {
    const all = parties.data ?? [];
    const text = q.trim().toLowerCase();
    const digits = text.replace(/\D/g, "");
    const hit = (p: OrderPartyOption) =>
      !text ||
      p.name.toLowerCase().includes(text) ||
      (p.customerId ?? "").toLowerCase().includes(text) ||
      (digits.length >= 4 && p.phone.replace(/\D/g, "").includes(digits));
    const matches = all.filter(hit);
    return {
      customers: matches.filter((p) => p.kind === "customer").slice(0, 8),
      leads: matches.filter((p) => p.kind === "lead").slice(0, 6),
    };
  }, [parties.data, q]);

  if (parties.error)
    return (
      <ErrorState
        title="Customers could not be loaded"
        description="Retry before selecting a customer for this order."
        onRetry={parties.refetch}
      />
    );
  if (!parties.data) return <Skeleton className="h-10" />;
  const item = (p: OrderPartyOption) => (
    <CommandItem
      key={p.leadId}
      value={p.leadId}
      onSelect={() => {
        onChange(p);
        setOpen(false);
        setQ("");
      }}
      className="flex items-center gap-2"
    >
      <Check
        className={cn("size-4 shrink-0", value?.leadId === p.leadId ? "opacity-100" : "opacity-0")}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm">{p.name}</span>
        <span className="block truncate text-[11px] text-muted-foreground">
          {p.customerId ?? "Lead"} · {p.phone} · {p.course}
        </span>
      </span>
    </CommandItem>
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id="co-leadId"
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "co-leadId-error" : undefined}
          className={cn(
            "h-10 w-full justify-between px-3 font-normal",
            !value && "text-muted-foreground",
            error && "border-destructive",
          )}
        >
          <span className="truncate">
            {value ? `${value.name} · ${value.customerId ?? "lead"}` : "Search customers or leads"}
          </span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Name, customer ID or phone"
            value={q}
            onValueChange={setQ}
            aria-label="Search customers or leads"
          />
          <CommandList className="max-h-72">
            <CommandEmpty>No one matches “{q}”.</CommandEmpty>
            {customers.length ? (
              <CommandGroup heading="Customers">{customers.map(item)}</CommandGroup>
            ) : null}
            {leads.length ? (
              <CommandGroup heading="Open leads · ordering converts them">
                {leads.map(item)}
              </CommandGroup>
            ) : null}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function SummaryRow({
  label,
  value,
  strong,
  tone,
}: {
  label: string;
  value: string;
  strong?: boolean;
  tone?: "success" | "muted";
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1 text-sm">
      <dt className={cn("text-muted-foreground", strong && "font-medium text-foreground")}>
        {label}
      </dt>
      <dd
        className={cn(
          "tabular",
          strong ? "text-base font-semibold" : "font-medium",
          tone === "success" && "text-success",
          tone === "muted" && "text-muted-foreground",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function CreateOrderForm({
  onDone,
  onCreated,
}: {
  onDone: () => void;
  onCreated: (orderId: string) => void;
}) {
  const { createOrder } = useSalesMutations();
  const courseOptions = useCourseOptions();
  const priceOf = useCoursePrice();
  const terms = useSalesTerms();
  const { rate: COMMISSION_RATE, pendingDays, canDiscount } = terms;
  const parties = useSalesOrderParties(true);
  const [party, setParty] = useState<OrderPartyOption | null>(null);
  const [f, setF] = useState({
    course: "",
    amount: "",
    discount: "",
    method: "cash" as PaymentMethod,
    received: "paid" as Received,
    notes: "",
  });
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => {
    setF((s) => ({ ...s, ...patch }));
    setErrors((e) => {
      const next = { ...e };
      for (const k of Object.keys(patch)) next[k] = undefined;
      return next;
    });
  };

  const subtotal = Number(f.amount) || 0;
  const discount = Math.min(Number(f.discount) || 0, subtotal);
  const total = subtotal - discount;
  const commission = Math.round((total * COMMISSION_RATE) / 100);
  const discountPct = subtotal ? Math.round((discount / subtotal) * 100) : 0;

  async function submit() {
    if (terms.error || terms.loading || parties.error || parties.loading || !parties.data) return;
    if (!party) {
      setErrors({ leadId: "Choose who the order is for." });
      focusById("co-leadId");
      return;
    }
    setBusy(true);
    try {
      const o = await createOrder({
        leadId: party.leadId,
        course: f.course,
        amount: subtotal,
        discount,
        method: f.method,
        payment: f.received,
        notes: f.notes,
      });
      toast.success("Order created.", {
        description: `${o.id} · ${party.name} · ${formatCurrency(o.amount)} · ${formatCurrency(o.commission)} commission pending`,
        action: { label: "View", onClick: () => onCreated(o.id) },
      });
      onDone();
    } catch (error) {
      if (error instanceof SalesFieldError) {
        setErrors({ [error.field]: error.message });
        focusById(`co-${error.field}`);
      } else toast.error("Couldn't create the order. Try again.");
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
        <FormField id="co-leadId" label="Customer" required error={errors["leadId"]}>
          <CustomerPicker
            value={party}
            error={errors["leadId"]}
            onChange={(p) => {
              setParty(p);
              setErrors((e) => ({ ...e, leadId: undefined }));
              // Suggest the course they're interested in (or bought last) as a starting point.
              if (!f.course && p.kind === "lead")
                set({ course: p.course, amount: String(priceOf(p.course)) });
            }}
          />
        </FormField>
        {party?.kind === "lead" ? (
          <p className="-mt-3 text-xs text-muted-foreground">
            {party.name} is still a lead — this order converts them to a customer.
          </p>
        ) : null}

        <FormField id="co-course" label="Course" required error={errors["course"]}>
          <SelectControl
            id="co-course"
            value={f.course}
            placeholder="Choose a course"
            error={errors["course"]}
            options={courseOptions}
            onChange={(course) => set({ course, amount: String(priceOf(course)) })}
          />
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            id="co-amount"
            label="Amount (PKR)"
            required
            error={errors["amount"]}
            hint="The course price — set by TST."
          >
            <Input
              {...inputA11y("co-amount", errors["amount"])}
              readOnly
              inputMode="numeric"
              value={f.amount ? Number(f.amount).toLocaleString("en-US") : ""}
              onChange={(e) => set({ amount: digitsOnly(e.target.value) })}
            />
          </FormField>
          {canDiscount ? (
            <FormField id="co-discount" label="Discount (PKR)" error={errors["discount"]}>
              <Input
                {...inputA11y("co-discount", errors["discount"])}
                inputMode="numeric"
                placeholder="0"
                value={f.discount ? Number(f.discount).toLocaleString("en-US") : ""}
                onChange={(e) => set({ discount: digitsOnly(e.target.value) })}
              />
            </FormField>
          ) : null}
        </div>
        {canDiscount ? (
          <div className="-mt-2 flex flex-wrap items-center gap-1.5" aria-label="Quick discounts">
            {DISCOUNT_PRESETS.map((pct) => (
              <button
                key={pct}
                type="button"
                disabled={!subtotal}
                onClick={() =>
                  set({
                    discount: pct ? String(Math.round((subtotal * pct) / 100 / 100) * 100) : "",
                  })
                }
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-[11px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-40",
                  discountPct === pct && subtotal
                    ? "border-primary/40 bg-primary-soft font-medium text-primary"
                    : "border-border text-muted-foreground hover:bg-surface",
                )}
              >
                {pct ? `${pct}% off` : "No discount"}
              </button>
            ))}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField id="co-method" label="Payment method" required error={errors["method"]}>
            <SelectControl
              id="co-method"
              value={f.method}
              options={PAYMENT_METHODS}
              onChange={(method) => set({ method })}
            />
          </FormField>
          <FormField id="co-received" label="Payment received" error={undefined}>
            <SelectControl
              id="co-received"
              value={f.received}
              options={[
                { value: "paid", label: "Paid in full" },
                { value: "partial", label: "Instalments · half now" },
                { value: "pending", label: "Not yet — awaiting payment" },
              ]}
              onChange={(received) => set({ received })}
            />
          </FormField>
        </div>

        <FormField
          id="co-notes"
          label="Notes"
          error={errors["notes"]}
          hint={`${f.notes.length}/300`}
        >
          <Textarea
            {...inputA11y("co-notes", errors["notes"])}
            className="min-h-20"
            value={f.notes}
            maxLength={300}
            placeholder="Optional — e.g. employer invoice, receipt number"
            onChange={(e) => set({ notes: e.target.value })}
          />
        </FormField>

        <section
          aria-label="Order summary"
          className="rounded-xl border border-border bg-surface/60 px-4 py-3"
        >
          <dl>
            <SummaryRow label="Subtotal" value={formatCurrency(subtotal)} />
            <SummaryRow
              label={discountPct ? `Discount (${discountPct}%)` : "Discount"}
              value={discount ? `− ${formatCurrency(discount)}` : formatCurrency(0)}
              tone="muted"
            />
            <div className="my-1.5 border-t border-border" />
            <SummaryRow label="Final Amount" value={formatCurrency(total)} strong />
            {f.received !== "paid" && total ? (
              <SummaryRow
                label="Paid now"
                value={formatCurrency(
                  f.received === "partial" ? Math.round((total * 0.5) / 500) * 500 : 0,
                )}
                tone="muted"
              />
            ) : null}
            <SummaryRow
              label={`Estimated Commission (${COMMISSION_RATE}%)`}
              value={formatCurrency(commission)}
              tone="success"
            />
          </dl>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Payments you record are verified by TST; commission then stays pending for {pendingDays}{" "}
            days and is credited to your wallet.
          </p>
        </section>
      </div>
      <div className="flex flex-col-reverse gap-2 border-t border-border px-6 py-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onDone} disabled={busy}>
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={
            busy ||
            terms.error ||
            terms.loading ||
            parties.error ||
            parties.loading ||
            !parties.data
          }
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          Create Order
        </Button>
      </div>
    </form>
  );
}

export function CreateOrderDrawer({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (orderId: string) => void;
}) {
  const terms = useSalesTerms();
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-card p-0 sm:max-w-lg">
        <div className="border-b border-border px-6 py-5 pr-12">
          <SheetTitle>Create order</SheetTitle>
          <SheetDescription>
            {terms.error || terms.loading
              ? "Record a course sale once course and pricing data are available."
              : `Record a course sale. You earn ${terms.rate}% of the final amount.`}
          </SheetDescription>
        </div>
        {open ? (
          terms.error ? (
            <ErrorState
              title="Course and pricing data could not be loaded"
              description="Retry before creating an order."
              onRetry={terms.refetch}
            />
          ) : terms.loading ? (
            <Skeleton className="m-6 h-32" />
          ) : (
            <CreateOrderForm onDone={onClose} onCreated={onCreated} />
          )
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
