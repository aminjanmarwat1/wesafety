import { useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { ErrorState } from "@/components/common/states";
import { useSalesCustomer, useSalesMutations } from "@/hooks/useSalesAgentPortal";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  LEAD_SOURCES,
  SalesFieldError,
  type CustomerDetail,
  type LeadPriority,
  type LeadSource,
} from "@/api/sales";
import { FormField } from "../../admin/common/FormBits";
import { focusById, inputA11y } from "../../admin/common/formUtils";
import { SelectControl } from "../../admin/settings/SettingsBits";
import { when } from "../dashboard/salesMeta";
import { PriorityPicker } from "../leads/LeadForm";
import { useCourseOptions, useCoursePrice, useSalesTerms } from "../useSalesPreferences";
import { todayIso } from "../leads/leadsMeta";
import { batchLabel, type CustomerAction } from "./customerMeta";

type Errors = Record<string, string | undefined>;
/** What the agent can record here: paid in full, or half now on instalments. */
type Pay = "paid" | "partial";

const digitsOnly = (v: string) => v.replace(/[^\d]/g, "").slice(0, 7);

/** Local form state + a save runner that lands field errors on `${prefix}-<field>`. */
function useForm<T extends object>(initial: T) {
  const [f, setF] = useState(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<T>) => {
    setF((s) => ({ ...s, ...patch }));
    setErrors((e) => {
      const next = { ...e };
      for (const k of Object.keys(patch)) next[k] = undefined;
      return next;
    });
  };
  async function run(prefix: string, fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (error) {
      if (error instanceof SalesFieldError) {
        setErrors({ [error.field]: error.message });
        focusById(`${prefix}-${error.field}`);
      } else toast.error(error instanceof Error ? error.message : "Couldn't save that. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return { f, set, errors, setErrors, busy, run };
}

function Footer({
  submit,
  busy,
  onCancel,
}: {
  submit: string;
  busy: boolean;
  onCancel: () => void;
}) {
  return (
    <div className="flex flex-col-reverse gap-2 border-t border-border px-6 py-4 sm:flex-row sm:justify-end">
      <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
        Cancel
      </Button>
      <Button type="submit" disabled={busy}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : null}
        {submit}
      </Button>
    </div>
  );
}

function Form({ onSubmit, children }: { onSubmit: () => void; children: ReactNode }) {
  return (
    <form
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      {children}
    </form>
  );
}

function Body({ children }: { children: ReactNode }) {
  return <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">{children}</div>;
}

function Choice<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
  error,
}: {
  id: string;
  label: string;
  value: T;
  options: { value: T; label: string; hint?: string | undefined }[];
  onChange: (v: T) => void;
  error?: string | undefined;
}) {
  return (
    <div className="space-y-1.5">
      <p id={`${id}-label`} className="text-xs font-medium">
        {label}
      </p>
      <div
        id={id}
        role="radiogroup"
        aria-labelledby={`${id}-label`}
        aria-describedby={error ? `${id}-error` : undefined}
        tabIndex={-1}
        className="grid grid-cols-1 gap-2 outline-none sm:grid-cols-2"
      >
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              "rounded-lg border px-3 py-2 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/30",
              value === o.value
                ? "border-primary/40 bg-primary-soft font-medium"
                : "border-border text-muted-foreground hover:bg-surface",
              error && "border-destructive/60",
            )}
          >
            {o.label}
            {o.hint ? (
              <span className="block text-[11px] font-normal text-muted-foreground">{o.hint}</span>
            ) : null}
          </button>
        ))}
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Amount paid + paid in full / instalments, with the agent's commission. */
function PaymentFields({
  prefix,
  amount,
  payment,
  errors,
  onChange,
}: {
  prefix: string;
  amount: string;
  payment: Pay;
  errors: Errors;
  onChange: (patch: { amount?: string; payment?: Pay }) => void;
}) {
  const value = Number(amount) || 0;
  const { rate: COMMISSION_RATE, pendingDays } = useSalesTerms();
  return (
    <>
      <FormField
        id={`${prefix}-amount`}
        label="Course fee (PKR)"
        required
        error={errors["amount"]}
        hint={
          value > 0
            ? `Your commission: ${formatCurrency(Math.round((value * COMMISSION_RATE) / 100))} (${COMMISSION_RATE}%) · pending for ${pendingDays} days once TST verifies the payment`
            : "The course price — set by TST."
        }
      >
        <Input
          {...inputA11y(`${prefix}-amount`, errors["amount"])}
          inputMode="numeric"
          readOnly
          value={amount ? Number(amount).toLocaleString("en-US") : ""}
          onChange={(e) => onChange({ amount: digitsOnly(e.target.value) })}
        />
      </FormField>
      <Choice
        id={`${prefix}-payment`}
        label="Payment"
        value={payment}
        onChange={(p) => onChange({ payment: p })}
        options={[
          { value: "paid", label: "Paid in full" },
          {
            value: "partial",
            label: "Instalments",
            hint: value
              ? `${formatCurrency(Math.round((value * 0.5) / 500) * 500)} paid now`
              : "Half now, half later",
          },
        ]}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Add customer
// ---------------------------------------------------------------------------

function AddCustomerForm({
  onDone,
  onCreated,
}: {
  onDone: () => void;
  onCreated: (id: string) => void;
}) {
  const COURSE_OPTIONS = useCourseOptions();
  const priceOf = useCoursePrice();
  const { addCustomer } = useSalesMutations();
  const s = useForm({
    name: "",
    email: "",
    phone: "",
    source: "Walk-in" as LeadSource,
    course: "",
    amount: "",
    payment: "paid" as Pay,
    notes: "",
  });
  return (
    <Form
      onSubmit={() =>
        void s.run("cust", async () => {
          if (!s.f.amount && s.f.course) {
            s.setErrors({ amount: "Enter the course fee." });
            focusById("cust-amount");
            return;
          }
          const c = await addCustomer({
            name: s.f.name,
            email: s.f.email,
            phone: s.f.phone,
            source: s.f.source,
            course: s.f.course,
            amount: s.f.amount ? Number(s.f.amount) : undefined,
            payment: s.f.payment,
            notes: s.f.notes,
          });
          toast.success("Customer added.", {
            description: `${c.name} · ${c.customerId} · ${c.course}`,
            action: { label: "View", onClick: () => onCreated(c.customerId) },
          });
          onDone();
        })
      }
    >
      <Body>
        <FormField id="cust-name" label="Full name" required error={s.errors["name"]}>
          <Input
            {...inputA11y("cust-name", s.errors["name"])}
            value={s.f.name}
            maxLength={60}
            autoComplete="off"
            onChange={(e) => s.set({ name: e.target.value })}
          />
        </FormField>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField id="cust-phone" label="Phone" required error={s.errors["phone"]}>
            <Input
              {...inputA11y("cust-phone", s.errors["phone"])}
              value={s.f.phone}
              inputMode="tel"
              placeholder="0300 1234567"
              maxLength={16}
              onChange={(e) => s.set({ phone: e.target.value })}
            />
          </FormField>
          <FormField id="cust-email" label="Email" error={s.errors["email"]}>
            <Input
              {...inputA11y("cust-email", s.errors["email"])}
              type="email"
              value={s.f.email}
              maxLength={80}
              placeholder="Optional"
              onChange={(e) => s.set({ email: e.target.value })}
            />
          </FormField>
        </div>
        <FormField id="cust-source" label="Source" error={s.errors["source"]}>
          <SelectControl
            id="cust-source"
            value={s.f.source}
            options={LEAD_SOURCES.map((x) => ({ value: x, label: x }))}
            onChange={(source) => s.set({ source })}
          />
        </FormField>
        <FormField id="cust-course" label="Course" required error={s.errors["course"]}>
          <SelectControl
            id="cust-course"
            value={s.f.course}
            placeholder="Choose the course they bought"
            error={s.errors["course"]}
            options={COURSE_OPTIONS}
            onChange={(course) => s.set({ course, amount: String(priceOf(course)) })}
          />
        </FormField>
        <PaymentFields
          prefix="cust"
          amount={s.f.amount}
          payment={s.f.payment}
          errors={s.errors}
          onChange={s.set}
        />
        <FormField id="cust-notes" label="Notes" error={s.errors["notes"]}>
          <Textarea
            {...inputA11y("cust-notes", s.errors["notes"])}
            className="min-h-20"
            value={s.f.notes}
            maxLength={500}
            placeholder="Optional — e.g. employer, preferred batch times"
            onChange={(e) => s.set({ notes: e.target.value })}
          />
        </FormField>
        <p className="text-xs text-muted-foreground">
          The sale is recorded as an order. Place them in a batch afterwards with Enroll.
        </p>
      </Body>
      <Footer submit="Add customer" busy={s.busy} onCancel={onDone} />
    </Form>
  );
}

export function AddCustomerSheet({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (customerId: string) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-card p-0 sm:max-w-lg">
        <div className="border-b border-border px-6 py-5 pr-12">
          <SheetTitle>Add customer</SheetTitle>
          <SheetDescription>Someone who has already bought a course from you.</SheetDescription>
        </div>
        {open ? <AddCustomerForm onDone={onClose} onCreated={onCreated} /> : null}
      </SheetContent>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Actions on an existing customer
// ---------------------------------------------------------------------------

function EditForm({ d, onDone }: { d: CustomerDetail; onDone: () => void }) {
  const { updateCustomer } = useSalesMutations();
  const s = useForm({
    name: d.lead.name,
    email: d.lead.email ?? "",
    phone: d.lead.phone,
    notes: d.lead.notes,
  });
  return (
    <Form
      onSubmit={() =>
        void s.run("cedit", async () => {
          await updateCustomer(d.lead.id, s.f);
          toast.success("Customer updated.", { description: s.f.name.trim() });
          onDone();
        })
      }
    >
      <Body>
        <FormField id="cedit-name" label="Full name" required error={s.errors["name"]}>
          <Input
            {...inputA11y("cedit-name", s.errors["name"])}
            value={s.f.name}
            maxLength={60}
            onChange={(e) => s.set({ name: e.target.value })}
          />
        </FormField>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField id="cedit-phone" label="Phone" required error={s.errors["phone"]}>
            <Input
              {...inputA11y("cedit-phone", s.errors["phone"])}
              value={s.f.phone}
              inputMode="tel"
              maxLength={16}
              onChange={(e) => s.set({ phone: e.target.value })}
            />
          </FormField>
          <FormField id="cedit-email" label="Email" error={s.errors["email"]}>
            <Input
              {...inputA11y("cedit-email", s.errors["email"])}
              type="email"
              value={s.f.email}
              maxLength={80}
              placeholder="Optional"
              onChange={(e) => s.set({ email: e.target.value })}
            />
          </FormField>
        </div>
        <FormField
          id="cedit-notes"
          label="Notes"
          error={s.errors["notes"]}
          hint={`${s.f.notes.length}/500`}
        >
          <Textarea
            {...inputA11y("cedit-notes", s.errors["notes"])}
            className="min-h-24"
            value={s.f.notes}
            maxLength={500}
            onChange={(e) => s.set({ notes: e.target.value })}
          />
        </FormField>
      </Body>
      <Footer submit="Save changes" busy={s.busy} onCancel={onDone} />
    </Form>
  );
}

function OrderForm({ d, onDone }: { d: CustomerDetail; onDone: () => void }) {
  const COURSE_OPTIONS = useCourseOptions();
  const priceOf = useCoursePrice();
  const { createOrder, enroll } = useSalesMutations();
  const batches = useSalesTerms().batches.slice(0, 4);
  const s = useForm({
    course: "",
    amount: "",
    payment: "paid" as Pay,
    batch: "later",
  });
  return (
    <Form
      onSubmit={() =>
        void s.run("order", async () => {
          const o = await createOrder({
            leadId: d.lead.id,
            course: s.f.course,
            amount: Number(s.f.amount) || 0,
            payment: s.f.payment,
          });
          if (s.f.batch !== "later")
            await enroll(d.lead.id, { course: o.course, batch: s.f.batch });
          toast.success("Order created.", {
            description: `${o.id} · ${formatCurrency(o.amount)} · ${formatCurrency(o.commission)} commission pending`,
          });
          onDone();
        })
      }
    >
      <Body>
        <FormField id="order-course" label="Course" required error={s.errors["course"]}>
          <SelectControl
            id="order-course"
            value={s.f.course}
            placeholder="Choose a course"
            error={s.errors["course"]}
            options={COURSE_OPTIONS.map((o) => ({
              ...o,
              label: d.customer.courses.includes(o.value) ? `${o.label} · bought before` : o.label,
            }))}
            onChange={(course) => s.set({ course, amount: String(priceOf(course)) })}
          />
        </FormField>
        <PaymentFields
          prefix="order"
          amount={s.f.amount}
          payment={s.f.payment}
          errors={s.errors}
          onChange={s.set}
        />
        <FormField
          id="order-batch"
          label="Proposed commercial start date"
          error={s.errors["batch"]}
        >
          <SelectControl
            id="order-batch"
            value={s.f.batch}
            options={[
              { value: "later", label: "Decide later" },
              ...batches.map((b) => ({ value: b, label: `Proposed ${batchLabel(b)}` })),
            ]}
            onChange={(batch) => s.set({ batch })}
          />
          <p className="mt-1.5 text-xs text-muted-foreground">
            Suggested dates are generated weekly. LMS availability is not confirmed.
          </p>
        </FormField>
      </Body>
      <Footer submit="Create order" busy={s.busy} onCancel={onDone} />
    </Form>
  );
}

function EnrollForm({ d, onDone }: { d: CustomerDetail; onDone: () => void }) {
  const COURSE_OPTIONS = useCourseOptions();
  const priceOf = useCoursePrice();
  const { enroll } = useSalesMutations();
  const batches = useSalesTerms().batches.slice(0, 4);
  const waiting = [
    ...new Set(d.enrollments.filter((e) => e.status === "awaiting").map((e) => e.course)),
  ];
  const s = useForm({
    course: waiting[0] ?? "",
    batch: batches[0] ?? "",
    amount: "",
    payment: "paid" as Pay,
  });
  const paid = waiting.includes(s.f.course);
  return (
    <Form
      onSubmit={() =>
        void s.run("enroll", async () => {
          const e = await enroll(d.lead.id, {
            course: s.f.course,
            batch: s.f.batch,
            amount: paid ? undefined : Number(s.f.amount) || 0,
            payment: s.f.payment,
          });
          toast.success(`Commercial seat recorded for ${e.course}.`, {
            description: `${d.lead.name} · proposed start ${batchLabel(s.f.batch)} · LMS access requires separate confirmation`,
          });
          onDone();
        })
      }
    >
      <Body>
        {waiting.length ? (
          <p className="rounded-lg bg-warning-soft px-3 py-2 text-xs text-foreground">
            Bought, waiting for a batch: <span className="font-medium">{waiting.join(", ")}</span>
          </p>
        ) : null}
        <FormField id="enroll-course" label="Course" required error={s.errors["course"]}>
          <SelectControl
            id="enroll-course"
            value={s.f.course}
            placeholder="Choose a course"
            error={s.errors["course"]}
            options={[
              ...waiting.map((c) => ({ value: c, label: `${c} · bought, awaiting a batch` })),
              ...COURSE_OPTIONS.filter((o) => !waiting.includes(o.value)),
            ]}
            onChange={(course) =>
              s.set({ course, amount: waiting.includes(course) ? "" : String(priceOf(course)) })
            }
          />
        </FormField>
        <Choice
          id="enroll-batch"
          label="Proposed commercial start date"
          value={s.f.batch}
          error={s.errors["batch"]}
          onChange={(batch) => s.set({ batch })}
          options={batches.map((b) => ({
            value: b,
            label: `Proposed ${batchLabel(b)}`,
            hint: "Suggested date · LMS availability unconfirmed",
          }))}
        />
        <p className="text-xs text-muted-foreground">
          This records a commercial seat and proposed start date. It does not confirm enrollment in
          the LMS.
        </p>
        {s.f.course && !paid ? (
          <>
            <p className="text-xs text-muted-foreground">
              They haven't paid for this course yet — enrolling records the order too.
            </p>
            <PaymentFields
              prefix="enroll"
              amount={s.f.amount}
              payment={s.f.payment}
              errors={s.errors}
              onChange={s.set}
            />
          </>
        ) : null}
      </Body>
      <Footer submit="Enroll" busy={s.busy} onCancel={onDone} />
    </Form>
  );
}

function FollowUpForm({ d, onDone }: { d: CustomerDetail; onDone: () => void }) {
  const { recordFollowUp } = useSalesMutations();
  const tomorrow = new Date(Date.now() + 86_400_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const s = useForm({
    date: `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}`,
    time: "11:00",
    priority: "medium" as LeadPriority,
    note: "",
  });
  return (
    <Form
      onSubmit={() =>
        void s.run("cfu", async () => {
          const f = await recordFollowUp({ leadId: d.lead.id, ...s.f, contacted: false });
          toast.success("Follow-up added.", { description: `${d.lead.name} · ${when(f.at)}` });
          onDone();
        })
      }
    >
      <Body>
        <div className="grid grid-cols-2 gap-3">
          <FormField id="cfu-date" label="Date" required error={s.errors["date"]}>
            <Input
              {...inputA11y("cfu-date", s.errors["date"])}
              type="date"
              min={todayIso()}
              value={s.f.date}
              onChange={(e) => s.set({ date: e.target.value })}
            />
          </FormField>
          <FormField id="cfu-time" label="Time" required error={s.errors["time"]}>
            <Input
              {...inputA11y("cfu-time", s.errors["time"])}
              type="time"
              value={s.f.time}
              onChange={(e) => s.set({ time: e.target.value })}
            />
          </FormField>
        </div>
        <PriorityPicker
          id="cfu-priority"
          value={s.f.priority}
          onChange={(priority) => s.set({ priority })}
        />
        <FormField id="cfu-note" label="What's the call about?" required error={s.errors["note"]}>
          <Textarea
            {...inputA11y("cfu-note", s.errors["note"])}
            className={cn("min-h-24", s.errors["note"] && "border-destructive")}
            value={s.f.note}
            maxLength={240}
            placeholder="e.g. Check how the course is going; offer IOSH Managing Safely"
            onChange={(e) => s.set({ note: e.target.value })}
          />
        </FormField>
      </Body>
      <Footer submit="Add follow-up" busy={s.busy} onCancel={onDone} />
    </Form>
  );
}

const META: Record<CustomerAction, { title: string; description: string }> = {
  edit: { title: "Edit customer", description: "Contact details and notes." },
  order: { title: "Create order", description: "Record another course sale for this customer." },
  enroll: {
    title: "Record commercial seat",
    description: "Record a proposed start date; LMS access is confirmed separately.",
  },
  followup: { title: "Add follow-up", description: "Book a check-in or next-course call." },
};

function ActionBody({
  customerId,
  action,
  onDone,
}: {
  customerId: string;
  action: CustomerAction;
  onDone: () => void;
}) {
  const q = useSalesCustomer(customerId);
  if (q.error)
    return (
      <div className="p-6">
        <ErrorState onRetry={q.refetch} />
      </div>
    );
  if (!q.data)
    return (
      <div className="space-y-4 p-6" aria-busy="true">
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
        <Skeleton className="h-24" />
      </div>
    );
  const d = q.data;
  switch (action) {
    case "edit":
      return <EditForm d={d} onDone={onDone} />;
    case "order":
      return <OrderForm d={d} onDone={onDone} />;
    case "enroll":
      return <EnrollForm d={d} onDone={onDone} />;
    default:
      return <FollowUpForm d={d} onDone={onDone} />;
  }
}

/** One sheet for Edit / Create Order / Enroll / Add Follow-up on a customer. */
export function CustomerActionSheet({
  target,
  onClose,
}: {
  target: { customerId: string; name: string; action: CustomerAction } | null;
  onClose: () => void;
}) {
  const meta = target ? META[target.action] : null;
  return (
    <Sheet open={Boolean(target)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-card p-0 sm:max-w-lg">
        <div className="border-b border-border px-6 py-5 pr-12">
          <SheetTitle>{meta?.title ?? "Customer"}</SheetTitle>
          <SheetDescription>
            {target ? `${target.name} · ${target.customerId}` : ""}
            {meta ? <span className="block">{meta.description}</span> : null}
          </SheetDescription>
        </div>
        {target ? (
          <ActionBody
            key={`${target.customerId}-${target.action}`}
            customerId={target.customerId}
            action={target.action}
            onDone={onClose}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
