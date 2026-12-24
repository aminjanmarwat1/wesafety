import { useState } from "react";
import { Loader2 } from "lucide-react";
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
import type { ApiCommissionRule, RuleInput, RuleList } from "@/api/commission-rules";
import type { ApiPartnerType } from "@/api/affiliates";
import { apiErrorMessage, apiFieldErrors } from "@/hooks/useAffiliates";
import { useCommissionMutations } from "@/hooks/useCommissions";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ChoiceChips, FormField } from "../common/FormBits";
import { focusById, inputA11y } from "../common/formUtils";

type Draft = Omit<RuleInput, "rate" | "priority"> & { rate: string; priority: string };
type Errors = Partial<Record<keyof RuleInput | "form", string | undefined>>;

/** Today in the business timezone (Asia/Karachi). */
export const businessToday = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);

function emptyDraft(): Draft {
  return {
    name: "",
    affiliateId: null,
    courseId: null,
    categoryId: null,
    partnerType: null,
    rateType: "percent",
    rate: "",
    priority: "0",
    validFrom: businessToday(),
    validTo: null,
    status: "active",
    notes: "",
  };
}

function fromRule(r: ApiCommissionRule): Draft {
  return {
    name: r.name,
    affiliateId: r.affiliate?.id ?? null,
    courseId: r.course?.id ?? null,
    categoryId: r.category?.id ?? null,
    partnerType: r.partnerType,
    rateType: r.rateType,
    rate: String(r.rate),
    priority: String(r.priority),
    validFrom: r.validFrom ?? businessToday(),
    validTo: r.validTo,
    status: r.status,
    notes: r.notes,
  };
}

const ALL = "__all__";

export function RuleDialog({
  open,
  editing,
  data,
  onClose,
}: {
  open: boolean;
  editing: ApiCommissionRule | null;
  data: RuleList | undefined;
  onClose: () => void;
}) {
  const { createRule, updateRule } = useCommissionMutations();
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const key = open ? (editing?.id ?? "new") : null;
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  if (key !== openedFor) {
    setOpenedFor(key);
    setDraft(editing ? fromRule(editing) : emptyDraft());
    setErrors({});
  }

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setDraft((d) => ({ ...d, [k]: v }));
    setErrors((e) =>
      e[k as keyof Errors] || e.form ? { ...e, [k]: undefined, form: undefined } : e,
    );
  };
  const limits = data?.limits;
  const options = data?.options;
  const rate = Number(draft.rate.replace(/,/g, ""));
  const course = options?.courses.find((c) => c.id === draft.courseId) ?? options?.courses[0];
  const example =
    course && rate > 0
      ? draft.rateType === "percent"
        ? Math.round(course.price * rate) / 100
        : Math.min(rate, course.price)
      : null;
  const max =
    draft.rateType === "percent"
      ? `${limits?.maxPercent ?? 15}%`
      : limits?.maxFixed == null
        ? "no limit"
        : formatCurrency(limits.maxFixed);

  async function submit() {
    const found: Errors = {};
    if (draft.name.trim().length < 3) found.name = "Give the rule a name of at least 3 characters.";
    if (!(rate > 0))
      found.rate =
        draft.rateType === "percent" ? "Enter a rate above 0." : "Enter an amount above 0.";
    else if (draft.rateType === "percent" && rate > (limits?.maxPercent ?? 100))
      found.rate = `Rates above ${limits?.maxPercent}% need a Super Admin.`;
    else if (draft.rateType === "fixed" && limits?.maxFixed != null && rate > limits.maxFixed)
      found.rate = `Amounts above ${formatCurrency(limits.maxFixed)} need a Super Admin.`;
    if (!/^-?\d+$/.test(draft.priority) || Math.abs(Number(draft.priority)) > 100)
      found.priority = "Priority is a whole number from -100 to 100.";
    if (!draft.validFrom) found.validFrom = "Choose a start date.";
    if (draft.validTo && draft.validFrom && draft.validTo < draft.validFrom)
      found.validTo = "The end date must be on or after the start date.";
    setErrors(found);
    const first = (["name", "rate", "priority", "validFrom", "validTo"] as const).find(
      (k) => found[k],
    );
    if (first) return focusById(`rule-${first}`);
    const input: RuleInput = {
      ...draft,
      name: draft.name.trim(),
      notes: draft.notes.trim(),
      rate,
      priority: Number(draft.priority),
    };
    setBusy(true);
    try {
      const rule = editing ? await updateRule(editing.id, input) : await createRule(input);
      toast.success(editing ? `${rule.id} updated.` : `${rule.id} “${rule.name}” created.`);
      onClose();
    } catch (error) {
      const fields = apiFieldErrors(error) as Errors;
      setErrors(
        Object.keys(fields).length
          ? fields
          : { form: apiErrorMessage(error, "Couldn't save the rule.") },
      );
      const f = Object.keys(fields)[0];
      if (f) focusById(`rule-${f}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto rounded-xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${editing.id}` : "Create commission rule"}</DialogTitle>
          <DialogDescription>
            Applies to affiliate sales paid on or after the start date. The most specific active
            rule wins; commissions already earned keep their rule.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {errors.form ? (
            <p
              className="rounded-md bg-destructive-soft px-3 py-2 text-sm font-medium text-destructive"
              role="alert"
            >
              {errors.form}
            </p>
          ) : null}
          <FormField id="rule-name" label="Rule name" required error={errors.name}>
            <Input
              {...inputA11y("rule-name", errors.name)}
              maxLength={120}
              value={draft.name}
              onChange={(e) => set("name", e.target.value)}
              placeholder="NEBOSH October push"
            />
          </FormField>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField id="rule-affiliateId" label="Affiliate" error={errors.affiliateId}>
              <Select
                value={draft.affiliateId ?? ALL}
                onValueChange={(v) => v && set("affiliateId", v === ALL ? null : v)}
              >
                <SelectTrigger id="rule-affiliateId" className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  <SelectItem value={ALL}>All affiliates</SelectItem>
                  {(options?.affiliates ?? []).map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name} · {a.code}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField id="rule-partnerType" label="Partner type" error={errors.partnerType}>
              <Select
                value={draft.partnerType ?? ALL}
                onValueChange={(v) =>
                  v && set("partnerType", v === ALL ? null : (v as ApiPartnerType))
                }
              >
                <SelectTrigger id="rule-partnerType" className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Any partner type</SelectItem>
                  {(options?.partnerTypes ?? []).map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField id="rule-courseId" label="Course" error={errors.courseId}>
              <Select
                value={draft.courseId === null ? ALL : String(draft.courseId)}
                onValueChange={(v) => {
                  if (!v) return;
                  set("courseId", v === ALL ? null : Number(v));
                  if (v !== ALL) set("categoryId", null);
                }}
              >
                <SelectTrigger
                  id="rule-courseId"
                  className={cn("h-10", errors.courseId && "border-destructive")}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  <SelectItem value={ALL}>Every course</SelectItem>
                  {(options?.courses ?? []).map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>
                      {c.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField
              id="rule-categoryId"
              label="Category"
              error={errors.categoryId}
              hint={draft.courseId ? "A course already sets its category." : undefined}
            >
              <Select
                value={draft.categoryId === null ? ALL : String(draft.categoryId)}
                onValueChange={(v) => v && set("categoryId", v === ALL ? null : Number(v))}
                disabled={draft.courseId !== null}
              >
                <SelectTrigger
                  id="rule-categoryId"
                  className={cn("h-10", errors.categoryId && "border-destructive")}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Any category</SelectItem>
                  {(options?.categories ?? []).map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          </div>
          <ChoiceChips<"percent" | "fixed">
            id="rule-rateType"
            label="Commission type"
            value={draft.rateType}
            onChange={(m) => {
              set("rateType", m);
              setErrors((e) => ({ ...e, rate: undefined }));
            }}
            options={[
              { value: "percent", label: "Percentage", description: "Of the amount charged" },
              { value: "fixed", label: "Fixed amount", description: "Per course sold" },
            ]}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              id="rule-rate"
              label={draft.rateType === "percent" ? "Rate (%)" : "Amount (PKR)"}
              required
              error={errors.rate}
              hint={`You can set up to ${max}.`}
            >
              <Input
                {...inputA11y("rule-rate", errors.rate)}
                inputMode="decimal"
                value={draft.rate}
                onChange={(e) => set("rate", e.target.value)}
                placeholder={draft.rateType === "percent" ? "12" : "2000"}
              />
            </FormField>
            <FormField
              id="rule-priority"
              label="Priority"
              error={errors.priority}
              hint="Breaks ties between equally specific rules."
            >
              <Input
                {...inputA11y("rule-priority", errors.priority)}
                inputMode="numeric"
                value={draft.priority}
                onChange={(e) => set("priority", e.target.value)}
              />
            </FormField>
            <FormField id="rule-validFrom" label="Starts" required error={errors.validFrom}>
              <Input
                {...inputA11y("rule-validFrom", errors.validFrom)}
                type="date"
                min={
                  editing && editing.validFrom && editing.validFrom < businessToday()
                    ? editing.validFrom
                    : businessToday()
                }
                value={draft.validFrom}
                onChange={(e) => set("validFrom", e.target.value)}
              />
            </FormField>
            <FormField id="rule-validTo" label="Ends" error={errors.validTo} hint="Optional">
              <Input
                {...inputA11y("rule-validTo", errors.validTo)}
                type="date"
                min={draft.validFrom}
                value={draft.validTo ?? ""}
                onChange={(e) => set("validTo", e.target.value || null)}
              />
            </FormField>
          </div>
          <ChoiceChips<"active" | "inactive">
            id="rule-status"
            label="Status"
            value={draft.status}
            onChange={(s) => set("status", s)}
            options={[
              { value: "active", label: "Active", description: "Applies from the start date" },
              { value: "inactive", label: "Inactive", description: "Saved as a draft" },
            ]}
          />
          <FormField id="rule-notes" label="Notes" error={errors.notes}>
            <Textarea
              id="rule-notes"
              rows={2}
              maxLength={500}
              value={draft.notes}
              onChange={(e) => set("notes", e.target.value)}
              placeholder="Why this rule exists"
            />
          </FormField>
          {example !== null && course ? (
            <p
              className="rounded-lg border border-border bg-surface/60 px-3 py-2.5 text-sm"
              aria-live="polite"
            >
              On <span className="font-medium">{course.title}</span> ({formatCurrency(course.price)}
              ) this pays{" "}
              <span className="font-semibold text-primary">{formatCurrency(example)}</span> — the
              server works out the real amount from what's actually charged.
            </p>
          ) : null}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {editing ? "Save rule" : "Create rule"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
