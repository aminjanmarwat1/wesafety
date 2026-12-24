import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useSalesLeadOptions, useSalesMutations } from "@/hooks/useSalesAgentPortal";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { LEAD_SOURCES, SalesFieldError, type FollowUpPriority, type LeadSource } from "@/api/sales";
import { FormField } from "../../admin/common/FormBits";
import { focusById, inputA11y } from "../../admin/common/formUtils";
import { SelectControl } from "../../admin/settings/SettingsBits";
import { useCourseOptions, useCoursePrice, useSalesTerms } from "../useSalesPreferences";
import { PRIORITY } from "./salesMeta";

export type QuickAction = "lead" | "customer" | "order" | "followup";

const META: Record<QuickAction, { title: string; description: string; submit: string }> = {
  lead: {
    title: "Add lead",
    description: "Someone interested in a course. They start as New until you call them.",
    submit: "Add lead",
  },
  customer: {
    title: "Add customer",
    description: "A person who has already enrolled — they count as converted.",
    submit: "Add customer",
  },
  order: {
    title: "Create order",
    description: "Record a course sale. Commission is pending approval for 7 days.",
    submit: "Create order",
  },
  followup: {
    title: "Record follow-up",
    description: "Book the next call with a lead so it shows in your follow-ups.",
    submit: "Save follow-up",
  },
};

const pad = (n: number) => String(n).padStart(2, "0");
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const nextHour = () => `${pad(Math.min(23, new Date().getHours() + 1))}:00`;

function QuickForm({ action, onDone }: { action: QuickAction; onDone: () => void }) {
  const m = useSalesMutations();
  const COURSE_OPTIONS = useCourseOptions();
  const priceOf = useCoursePrice();
  const { rate } = useSalesTerms();
  const needsLeads = action === "order" || action === "followup";
  const options = useSalesLeadOptions(needsLeads);
  const [f, setF] = useState({
    name: "",
    phone: "",
    course: "",
    source: "" as LeadSource | "",
    leadId: "",
    amount: "",
    date: todayIso(),
    time: nextHour(),
    priority: "medium" as FollowUpPriority,
    note: "",
  });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => {
    setF((s) => ({ ...s, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const people =
    action === "order"
      ? [...(options.data?.customers ?? []), ...(options.data?.open ?? [])]
      : (options.data?.open ?? []);

  async function submit() {
    setBusy(true);
    try {
      if (action === "lead") {
        const l = await m.addLead({
          name: f.name,
          phone: f.phone,
          course: f.course,
          source: f.source,
        });
        toast.success("Lead added.", { description: `${l.name} · ${l.course}` });
      } else if (action === "customer") {
        const c = await m.addCustomer({ name: f.name, phone: f.phone, course: f.course });
        toast.success("Customer added.", { description: `${c.name} · ${c.course}` });
      } else if (action === "order") {
        const o = await m.createOrder({
          leadId: f.leadId,
          course: f.course,
          amount: Number(f.amount.replace(/[^\d]/g, "")) || 0,
        });
        toast.success("Order created.", {
          description: `${o.id} · ${formatCurrency(o.amount)} · ${formatCurrency(o.commission)} commission pending`,
        });
      } else {
        const fu = await m.recordFollowUp({
          leadId: f.leadId,
          date: f.date,
          time: f.time,
          priority: f.priority,
          note: f.note,
        });
        toast.success("Follow-up saved.", {
          description: `${fu.customer} · ${new Date(fu.at).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}`,
        });
      }
      onDone();
    } catch (error) {
      if (error instanceof SalesFieldError) {
        setErrors({ [error.field]: error.message });
        focusById(`qa-${error.field}`);
      } else toast.error("Couldn't save that. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const personPicker = (
    <FormField
      id="qa-leadId"
      label={action === "order" ? "Customer" : "Lead"}
      required
      error={errors["leadId"]}
    >
      {options.data ? (
        <SelectControl
          id="qa-leadId"
          value={f.leadId}
          placeholder={action === "order" ? "Choose a customer" : "Choose a lead"}
          error={errors["leadId"]}
          options={people.map((p) => ({ value: p.id, label: `${p.name} · ${p.course}` }))}
          onChange={(v) => {
            set("leadId", v);
            const p = people.find((x) => x.id === v);
            if (p && action === "order") {
              const price = priceOf(p.course);
              setF((s) => ({
                ...s,
                leadId: v,
                course: p.course,
                amount: price ? String(price) : s.amount,
              }));
            }
          }}
        />
      ) : (
        <Skeleton className="h-10" />
      )}
    </FormField>
  );

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
        {action === "lead" || action === "customer" ? (
          <>
            <FormField id="qa-name" label="Full name" required error={errors["name"]}>
              <Input
                {...inputA11y("qa-name", errors["name"])}
                value={f.name}
                maxLength={60}
                autoComplete="off"
                onChange={(e) => set("name", e.target.value)}
              />
            </FormField>
            <FormField id="qa-phone" label="Mobile number" required error={errors["phone"]}>
              <Input
                {...inputA11y("qa-phone", errors["phone"])}
                value={f.phone}
                inputMode="tel"
                placeholder="0300 1234567"
                maxLength={16}
                onChange={(e) => set("phone", e.target.value)}
              />
            </FormField>
          </>
        ) : (
          personPicker
        )}

        {action !== "followup" ? (
          <FormField id="qa-course" label="Course" required error={errors["course"]}>
            <SelectControl
              id="qa-course"
              value={f.course}
              placeholder="Choose a course"
              error={errors["course"]}
              options={COURSE_OPTIONS}
              onChange={(v) => {
                set("course", v);
                if (action === "order") {
                  const price = priceOf(v);
                  if (price) setF((s) => ({ ...s, course: v, amount: String(price) }));
                }
              }}
            />
          </FormField>
        ) : null}

        {action === "lead" ? (
          <FormField id="qa-source" label="Source" required error={errors["source"]}>
            <SelectControl
              id="qa-source"
              value={f.source}
              placeholder="Where did they come from?"
              error={errors["source"]}
              options={LEAD_SOURCES.map((s) => ({ value: s, label: s }))}
              onChange={(v) => set("source", v)}
            />
          </FormField>
        ) : null}

        {action === "order" ? (
          <FormField
            id="qa-amount"
            label="Course price (PKR)"
            required
            error={errors["amount"]}
            hint={
              Number(f.amount) > 0
                ? `Your commission: ${formatCurrency(Math.round((Number(f.amount) * rate) / 100))} (${rate}%) · the price is set by the course`
                : "Defaults to the course price — lower it for a discount."
            }
          >
            <Input
              {...inputA11y("qa-amount", errors["amount"])}
              readOnly
              inputMode="numeric"
              value={f.amount ? Number(f.amount).toLocaleString("en-US") : ""}
              onChange={(e) => set("amount", e.target.value.replace(/[^\d]/g, "").slice(0, 7))}
            />
          </FormField>
        ) : null}

        {action === "followup" ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <FormField id="qa-date" label="Date" required error={errors["date"]}>
                <Input
                  {...inputA11y("qa-date", errors["date"])}
                  type="date"
                  min={todayIso()}
                  value={f.date}
                  onChange={(e) => set("date", e.target.value)}
                />
              </FormField>
              <FormField id="qa-time" label="Time" required error={errors["time"]}>
                <Input
                  {...inputA11y("qa-time", errors["time"])}
                  type="time"
                  value={f.time}
                  onChange={(e) => set("time", e.target.value)}
                />
              </FormField>
            </div>
            <div className="space-y-1.5">
              <p id="qa-priority-label" className="text-xs font-medium">
                Priority
              </p>
              <div
                role="radiogroup"
                aria-labelledby="qa-priority-label"
                className="grid grid-cols-3 gap-2"
              >
                {(["high", "medium", "low"] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    role="radio"
                    aria-checked={f.priority === p}
                    onClick={() => set("priority", p)}
                    className={cn(
                      "flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/30",
                      f.priority === p
                        ? "border-primary/40 bg-primary-soft font-medium"
                        : "border-border text-muted-foreground hover:bg-surface",
                    )}
                  >
                    <span
                      className={cn("size-2 rounded-full", PRIORITY[p].dot)}
                      aria-hidden="true"
                    />
                    {PRIORITY[p].label}
                  </button>
                ))}
              </div>
            </div>
            <FormField id="qa-note" label="Note" required error={errors["note"]}>
              <Textarea
                {...inputA11y("qa-note", errors["note"])}
                className={cn("min-h-24", errors["note"] && "border-destructive")}
                value={f.note}
                maxLength={240}
                placeholder="e.g. Share batch dates and the fee plan"
                onChange={(e) => set("note", e.target.value)}
              />
            </FormField>
          </>
        ) : null}
      </div>
      <div className="flex flex-col-reverse gap-2 border-t border-border px-6 py-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onDone} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          {META[action].submit}
        </Button>
      </div>
    </form>
  );
}

export function QuickActionDrawer({
  action,
  onClose,
}: {
  action: QuickAction | null;
  onClose: () => void;
}) {
  const meta = action ? META[action] : null;
  return (
    <Sheet open={Boolean(action)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-card p-0 sm:max-w-md">
        <div className="border-b border-border px-6 py-5 pr-12">
          <SheetTitle>{meta?.title ?? "Quick action"}</SheetTitle>
          <SheetDescription>{meta?.description}</SheetDescription>
        </div>
        {action ? <QuickForm key={action} action={action} onDone={onClose} /> : null}
      </SheetContent>
    </Sheet>
  );
}
