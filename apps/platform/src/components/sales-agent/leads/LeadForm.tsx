import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useSalesMutations } from "@/hooks/useSalesAgentPortal";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { LEAD_SOURCES, SalesFieldError, type LeadPriority, type LeadSource } from "@/api/sales";
import { FormField } from "../../admin/common/FormBits";
import { focusById, inputA11y } from "../../admin/common/formUtils";
import { SelectControl } from "../../admin/settings/SettingsBits";
import { PRIORITY } from "../dashboard/salesMeta";
import {
  useCourseOptions,
  useCoursePrice,
  useDefaultLeadPriority,
  useSalesTerms,
} from "../useSalesPreferences";
import { todayIso } from "./leadsMeta";

export interface LeadValues {
  name: string;
  email: string;
  phone: string;
  course: string;
  source: LeadSource | "";
  priority: LeadPriority;
  /** Digits only. */
  expectedValue: string;
  notes: string;
  followUpDate: string;
  followUpTime: string;
}

export type LeadErrors = Record<string, string | undefined>;

const SOURCE_OPTIONS = LEAD_SOURCES.map((s) => ({ value: s, label: s }));

export function PriorityPicker({
  id,
  value,
  onChange,
}: {
  id: string;
  value: LeadPriority;
  onChange: (p: LeadPriority) => void;
}) {
  return (
    <div className="space-y-1.5">
      <p id={`${id}-label`} className="text-xs font-medium">
        Priority
      </p>
      <div role="radiogroup" aria-labelledby={`${id}-label`} className="grid grid-cols-3 gap-2">
        {(["high", "medium", "low"] as const).map((p) => (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={value === p}
            onClick={() => onChange(p)}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/30",
              value === p
                ? "border-primary/40 bg-primary-soft font-medium"
                : "border-border text-muted-foreground hover:bg-surface",
            )}
          >
            <span className={cn("size-2 rounded-full", PRIORITY[p].dot)} aria-hidden="true" />
            {PRIORITY[p].label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The lead fields shared by "Add lead" and "Edit". Ids are `${prefix}-<field>`. */
export function LeadFields({
  prefix,
  values: f,
  errors,
  onChange,
  withFollowUp,
}: {
  prefix: string;
  values: LeadValues;
  errors: LeadErrors;
  onChange: (patch: Partial<LeadValues>) => void;
  withFollowUp: boolean;
}) {
  const id = (k: string) => `${prefix}-${k}`;
  const COURSE_OPTIONS = useCourseOptions();
  const priceOf = useCoursePrice();
  const { rate } = useSalesTerms();
  const value = Number(f.expectedValue);
  return (
    <>
      <FormField id={id("name")} label="Full name" required error={errors["name"]}>
        <Input
          {...inputA11y(id("name"), errors["name"])}
          value={f.name}
          maxLength={60}
          autoComplete="off"
          onChange={(e) => onChange({ name: e.target.value })}
        />
      </FormField>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField id={id("phone")} label="Phone" required error={errors["phone"]}>
          <Input
            {...inputA11y(id("phone"), errors["phone"])}
            value={f.phone}
            inputMode="tel"
            placeholder="0300 1234567"
            maxLength={16}
            onChange={(e) => onChange({ phone: e.target.value })}
          />
        </FormField>
        <FormField id={id("email")} label="Email" error={errors["email"]}>
          <Input
            {...inputA11y(id("email"), errors["email"])}
            type="email"
            value={f.email}
            maxLength={80}
            placeholder="Optional"
            autoComplete="off"
            onChange={(e) => onChange({ email: e.target.value })}
          />
        </FormField>
      </div>
      <FormField id={id("course")} label="Course" required error={errors["course"]}>
        <SelectControl
          id={id("course")}
          value={f.course}
          placeholder="Choose a course"
          error={errors["course"]}
          options={COURSE_OPTIONS}
          onChange={(v) => {
            const price = priceOf(v);
            // Follow the course price unless the agent typed their own value.
            const prev = priceOf(f.course);
            const auto = !f.expectedValue || Number(f.expectedValue) === prev;
            onChange({ course: v, ...(price && auto ? { expectedValue: String(price) } : {}) });
          }}
        />
      </FormField>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField id={id("source")} label="Source" required error={errors["source"]}>
          <SelectControl
            id={id("source")}
            value={f.source}
            placeholder="Where did they come from?"
            error={errors["source"]}
            options={SOURCE_OPTIONS}
            onChange={(v) => onChange({ source: v })}
          />
        </FormField>
        <FormField
          id={id("expectedValue")}
          label="Expected value (PKR)"
          error={errors["expectedValue"]}
          hint={
            value > 0
              ? `Your commission if they enrol: ${formatCurrency(Math.round((value * rate) / 100))}`
              : "Defaults to the course price."
          }
        >
          <Input
            {...inputA11y(id("expectedValue"), errors["expectedValue"])}
            inputMode="numeric"
            value={f.expectedValue ? Number(f.expectedValue).toLocaleString("en-US") : ""}
            onChange={(e) =>
              onChange({ expectedValue: e.target.value.replace(/[^\d]/g, "").slice(0, 7) })
            }
          />
        </FormField>
      </div>
      <PriorityPicker
        id={id("priority")}
        value={f.priority}
        onChange={(priority) => onChange({ priority })}
      />
      <FormField
        id={id("notes")}
        label="Notes"
        error={errors["notes"]}
        hint={`${f.notes.length}/500`}
      >
        <Textarea
          {...inputA11y(id("notes"), errors["notes"])}
          className={cn("min-h-20", errors["notes"] && "border-destructive")}
          value={f.notes}
          maxLength={500}
          placeholder="What are they looking for? Anything to remember on the next call."
          onChange={(e) => onChange({ notes: e.target.value })}
        />
      </FormField>
      {withFollowUp ? (
        <fieldset className="space-y-2">
          <legend className="text-xs font-medium">Next follow-up</legend>
          <div className="grid grid-cols-2 gap-3">
            <FormField id={id("followUpDate")} label="Date" error={errors["followUpDate"]}>
              <Input
                {...inputA11y(id("followUpDate"), errors["followUpDate"])}
                type="date"
                min={todayIso()}
                value={f.followUpDate}
                onChange={(e) => onChange({ followUpDate: e.target.value })}
              />
            </FormField>
            <FormField id={id("followUpTime")} label="Time" error={errors["followUpTime"]}>
              <Input
                {...inputA11y(id("followUpTime"), errors["followUpTime"])}
                type="time"
                value={f.followUpTime}
                onChange={(e) => onChange({ followUpTime: e.target.value })}
              />
            </FormField>
          </div>
          <p className="text-xs text-muted-foreground">
            Optional — the call shows in your follow-ups on that day.
          </p>
        </fieldset>
      ) : null}
    </>
  );
}

const EMPTY: LeadValues = {
  name: "",
  email: "",
  phone: "",
  course: "",
  source: "",
  priority: "medium",
  expectedValue: "",
  notes: "",
  followUpDate: "",
  followUpTime: "",
};

function AddLeadForm({
  onDone,
  onCreated,
}: {
  onDone: () => void;
  onCreated: (id: string) => void;
}) {
  const { addLead } = useSalesMutations();
  const defaultPriority = useDefaultLeadPriority();
  const [f, setF] = useState<LeadValues>({ ...EMPTY, priority: defaultPriority });
  const [errors, setErrors] = useState<LeadErrors>({});
  const [busy, setBusy] = useState(false);

  async function submit() {
    // Half a follow-up is a mistake worth flagging before the round trip.
    if (Boolean(f.followUpDate) !== Boolean(f.followUpTime)) {
      const field = f.followUpDate ? "followUpTime" : "followUpDate";
      setErrors({ [field]: f.followUpDate ? "Choose a time too." : "Choose a date too." });
      focusById(`add-${field}`);
      return;
    }
    setBusy(true);
    try {
      const lead = await addLead({
        name: f.name,
        email: f.email,
        phone: f.phone,
        course: f.course,
        source: f.source,
        priority: f.priority,
        expectedValue: f.expectedValue ? Number(f.expectedValue) : undefined,
        notes: f.notes,
        followUpDate: f.followUpDate || undefined,
        followUpTime: f.followUpTime || undefined,
      });
      toast.success("Lead created successfully.", {
        description: `${lead.name} · ${lead.course}`,
        action: { label: "View", onClick: () => onCreated(lead.id) },
      });
      onDone();
    } catch (error) {
      if (error instanceof SalesFieldError) {
        setErrors({ [error.field]: error.message });
        focusById(`add-${error.field}`);
      } else toast.error("Couldn't create the lead. Try again.");
    } finally {
      setBusy(false);
    }
  }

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
        <LeadFields
          prefix="add"
          values={f}
          errors={errors}
          withFollowUp
          onChange={(patch) => {
            setF((s) => ({ ...s, ...patch }));
            setErrors((e) => {
              const next = { ...e };
              for (const k of Object.keys(patch)) next[k] = undefined;
              return next;
            });
          }}
        />
      </div>
      <div className="flex flex-col-reverse gap-2 border-t border-border px-6 py-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onDone} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          Create lead
        </Button>
      </div>
    </form>
  );
}

export function AddLeadSheet({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-card p-0 sm:max-w-lg">
        <div className="border-b border-border px-6 py-5 pr-12">
          <SheetTitle>Add lead</SheetTitle>
          <SheetDescription>They start in New until you contact them.</SheetDescription>
        </div>
        {open ? <AddLeadForm onDone={onClose} onCreated={onCreated} /> : null}
      </SheetContent>
    </Sheet>
  );
}
