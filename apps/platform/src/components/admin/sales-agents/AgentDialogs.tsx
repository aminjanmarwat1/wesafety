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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useSalesAgentOptions } from "@/hooks/useAdminSalesAgents";
import {
  ADMIN_MAX_AGENT_RATE,
  LEAD_SOURCES,
  MAX_TARGET,
  MIN_AGENT_RATE,
  MIN_TARGET,
  parseNumber,
  validateLeadInput,
  type LeadInput,
  type PayoutDetailsInput,
  FieldError,
} from "@/api/salesAgents";

import { FormField } from "../common/FormBits";
import { focusById, inputA11y } from "../common/formUtils";

function useResetOn(key: string | null, reset: () => void) {
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  if (key !== openedFor) {
    setOpenedFor(key);
    reset();
  }
}

function ErrorLine({ id, children }: { id: string; children: ReactNode }) {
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

/** One number field (monthly target or commission rate). */
export function NumberDialog({
  target,
  kind,
  onClose,
  onConfirm,
}: {
  target: { id: string; name: string; value: number } | null;
  kind: "target" | "rate";
  onClose: () => void;
  onConfirm: (value: number) => Promise<void>;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useResetOn(target?.id ?? null, () => {
    setValue(target ? String(target.value) : "");
    setError(null);
  });
  const isRate = kind === "rate";

  async function submit() {
    const n = parseNumber(value);
    if (n === null)
      return setError(isRate ? "Enter a commission rate." : "Enter a monthly target.");
    if (isRate && n > ADMIN_MAX_AGENT_RATE)
      return setError(`Rates above ${ADMIN_MAX_AGENT_RATE}% need Super Admin approval.`);
    if (isRate && n < MIN_AGENT_RATE)
      return setError(`The rate must be at least ${MIN_AGENT_RATE}%.`);
    if (!isRate && (n < MIN_TARGET || n > MAX_TARGET))
      return setError(
        `Enter a target between ${formatCurrency(MIN_TARGET)} and ${formatCurrency(MAX_TARGET)}.`,
      );
    setBusy(true);
    try {
      await onConfirm(n);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  }

  const id = isRate ? "agent-rate" : "agent-target";
  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="rounded-xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isRate ? "Commission rate" : "Monthly target"}</DialogTitle>
          <DialogDescription>
            {isRate
              ? `${target?.name}'s rate on future sales. Commission already earned keeps its rate.`
              : `Revenue ${target?.name} should close each month. Used for performance and target tracking.`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <label htmlFor={id} className="text-xs font-medium">
            {isRate ? "Rate (%)" : "Target (PKR per month)"}
          </label>
          <div className={cn("relative", isRate ? "w-40" : "w-full")}>
            <Input
              id={id}
              inputMode="decimal"
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? `${id}-error` : `${id}-hint`}
              className={cn("h-10", isRate && "pr-8", error && "border-destructive")}
            />
            {isRate ? (
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                %
              </span>
            ) : null}
          </div>
          {error ? (
            <ErrorLine id={`${id}-error`}>{error}</ErrorLine>
          ) : (
            <p id={`${id}-hint`} className="text-xs text-muted-foreground">
              {isRate
                ? `Between ${MIN_AGENT_RATE}% and ${ADMIN_MAX_AGENT_RATE}%.`
                : parseNumber(value)
                  ? `${formatCurrency(parseNumber(value)!)} a month · ${formatCurrency(parseNumber(value)! * 3, { compact: true })} a quarter`
                  : `At least ${formatCurrency(MIN_TARGET)}.`}
            </p>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type LeadErrors = Partial<Record<keyof LeadInput, string | undefined>>;
const EMPTY_LEAD: LeadInput = {
  name: "",
  company: "",
  email: "",
  phone: "",
  courseId: "",
  seats: "1",
  source: "Phone",
  notes: "",
};

export function AddLeadDialog({
  agent,
  onClose,
  onConfirm,
}: {
  agent: { id: string; name: string } | null;
  onClose: () => void;
  onConfirm: (input: LeadInput) => Promise<void>;
}) {
  const [values, setValues] = useState<LeadInput>(EMPTY_LEAD);
  const [errors, setErrors] = useState<LeadErrors>({});
  const [busy, setBusy] = useState(false);
  useResetOn(agent?.id ?? null, () => {
    setValues(EMPTY_LEAD);
    setErrors({});
  });
  const set = <K extends keyof LeadInput>(key: K, value: LeadInput[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));
  };
  const courses = useSalesAgentOptions().data?.courses ?? [];
  const seats = parseNumber(values.seats) ?? 0;
  const price = courses.find((c) => c.id === values.courseId)?.price ?? 0;
  const estimate = values.courseId && seats > 0 ? price * seats : 0;

  async function submit() {
    const found = validateLeadInput(values);
    setErrors(found);
    const first = (["name", "email", "phone", "seats"] as const).find((k) => found[k]);
    if (first) return focusById(`lead-${first}`);
    setBusy(true);
    try {
      await onConfirm(values);
      onClose();
    } catch (err) {
      if (err instanceof FieldError) {
        setErrors({ [err.field]: err.message });
        focusById(`lead-${err.field}`);
      } else setErrors({ name: err instanceof Error ? err.message : "Couldn't add the lead." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={agent !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto rounded-xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add lead</DialogTitle>
          <DialogDescription>New enquiry in {agent?.name}'s pipeline.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField id="lead-name" label="Contact name" required error={errors.name}>
            <Input
              {...inputA11y("lead-name", errors.name)}
              maxLength={80}
              value={values.name}
              onChange={(e) => set("name", e.target.value)}
            />
          </FormField>
          <FormField
            id="lead-company"
            label="Company"
            error={undefined}
            hint="For corporate enquiries"
          >
            <Input
              {...inputA11y("lead-company", undefined)}
              maxLength={80}
              value={values.company}
              onChange={(e) => set("company", e.target.value)}
            />
          </FormField>
          <FormField id="lead-phone" label="Phone" error={errors.phone}>
            <Input
              {...inputA11y("lead-phone", errors.phone)}
              type="tel"
              maxLength={20}
              value={values.phone}
              onChange={(e) => set("phone", e.target.value)}
              placeholder="+92 300 1234567"
            />
          </FormField>
          <FormField id="lead-email" label="Email" error={errors.email}>
            <Input
              {...inputA11y("lead-email", errors.email)}
              type="email"
              maxLength={120}
              value={values.email}
              onChange={(e) => set("email", e.target.value)}
            />
          </FormField>
          <FormField id="lead-course" label="Course interest" error={undefined}>
            <Select
              value={values.courseId || "none"}
              onValueChange={(v) => set("courseId", v === "none" ? "" : v)}
            >
              <SelectTrigger id="lead-course" className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                <SelectItem value="none">Not decided</SelectItem>
                {courses.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField
            id="lead-seats"
            label="Seats"
            required
            error={errors.seats}
            hint={estimate ? `Estimated value ${formatCurrency(estimate)}` : undefined}
          >
            <Input
              {...inputA11y("lead-seats", errors.seats)}
              inputMode="numeric"
              value={values.seats}
              onChange={(e) => set("seats", e.target.value)}
            />
          </FormField>
          <FormField id="lead-source" label="Source" error={undefined} className="sm:col-span-2">
            <Select
              value={values.source}
              onValueChange={(v) => set("source", v as LeadInput["source"])}
            >
              <SelectTrigger id="lead-source" className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LEAD_SOURCES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField id="lead-notes" label="Notes" error={undefined} className="sm:col-span-2">
            <Textarea
              id="lead-notes"
              rows={2}
              maxLength={300}
              value={values.notes}
              onChange={(e) => set("notes", e.target.value)}
            />
          </FormField>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Add lead
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const PAYOUT_METHODS = [
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "jazzcash", label: "JazzCash" },
  { value: "easypaisa", label: "Easypaisa" },
];
const EMPTY_PAYOUT: PayoutDetailsInput = {
  method: "bank_transfer",
  bank: "",
  accountTitle: "",
  account: "",
};

/** The account a sales agent's payouts are sent to (stored once, only ever shown masked). */
export function PayoutAccountDialog({
  agent,
  current,
  onClose,
  onConfirm,
}: {
  agent: { id: string; name: string } | null;
  current: string | null;
  onClose: () => void;
  onConfirm: (input: PayoutDetailsInput) => Promise<void>;
}) {
  const [values, setValues] = useState<PayoutDetailsInput>(EMPTY_PAYOUT);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  useResetOn(agent?.id ?? null, () => {
    setValues(EMPTY_PAYOUT);
    setErrors({});
  });
  const set = <K extends keyof PayoutDetailsInput>(key: K, value: PayoutDetailsInput[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => ({ ...e, [`payout.${key}`]: undefined }));
  };
  async function submit() {
    setBusy(true);
    try {
      await onConfirm(values);
      onClose();
    } catch (err) {
      if (err instanceof FieldError) {
        setErrors({ [err.field]: err.message });
        focusById(`pa-${err.field.replace("payout.", "")}`);
      } else setErrors({ "payout.account": err instanceof Error ? err.message : "Couldn't save." });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={agent !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="rounded-xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Payout account</DialogTitle>
          <DialogDescription>
            Where {agent?.name}'s payouts are sent.{" "}
            {current ? `Current account: ${current}.` : "No account on file yet."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <FormField id="pa-method" label="Method" required error={errors["payout.method"]}>
            <Select value={values.method} onValueChange={(v) => v && set("method", v)}>
              <SelectTrigger id="pa-method" className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAYOUT_METHODS.map((m) => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          {values.method === "bank_transfer" ? (
            <FormField id="pa-bank" label="Bank" required error={errors["payout.bank"]}>
              <Input
                {...inputA11y("pa-bank", errors["payout.bank"])}
                maxLength={80}
                value={values.bank}
                onChange={(e) => set("bank", e.target.value)}
              />
            </FormField>
          ) : null}
          <FormField
            id="pa-accountTitle"
            label="Account title"
            required
            error={errors["payout.accountTitle"]}
          >
            <Input
              {...inputA11y("pa-accountTitle", errors["payout.accountTitle"])}
              maxLength={120}
              value={values.accountTitle}
              onChange={(e) => set("accountTitle", e.target.value)}
            />
          </FormField>
          <FormField
            id="pa-account"
            label={
              values.method === "bank_transfer" ? "Account number / IBAN" : "Mobile wallet number"
            }
            required
            error={errors["payout.account"]}
          >
            <Input
              {...inputA11y("pa-account", errors["payout.account"])}
              maxLength={34}
              autoComplete="off"
              value={values.account}
              onChange={(e) => set("account", e.target.value)}
            />
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy} onClick={() => void submit()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Save account
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
