import { useState } from "react";
import {
  CheckCircle2,
  GraduationCap,
  History,
  Info,
  Loader2,
  PartyPopper,
  Pencil,
  ShoppingBag,
} from "lucide-react";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { ApiError } from "@/api/client";
import { useEarnRules, useLoyaltyMutations, useLoyaltyOptions } from "@/hooks/useLoyalty";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { EarnKey, RuleView } from "@/api/loyalty";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { FormField } from "../common/FormBits";
import { focusById, inputA11y } from "../common/formUtils";
import { formatDay } from "../students/studentMeta";

const RULE_ICON: Record<EarnKey, typeof ShoppingBag> = {
  purchase: ShoppingBag,
  completion: GraduationCap,
  welcome: PartyPopper,
};

const valueText = (rule: Pick<RuleView, "unit">, value: number) =>
  rule.unit === "per_100"
    ? `${value} pt${value === 1 ? "" : "s"} per PKR 100`
    : `${formatNumber(value)} points`;

function RuleDialog({
  rule,
  unlimited,
  onClose,
}: {
  rule: RuleView | null;
  unlimited: boolean;
  onClose: () => void;
}) {
  const { updateRule } = useLoyaltyMutations();
  const [value, setValue] = useState("");
  const [active, setActive] = useState(true);
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<{ value?: string | undefined; note?: string | undefined }>(
    {},
  );
  const [busy, setBusy] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  if ((rule?.key ?? null) !== openedFor) {
    setOpenedFor(rule?.key ?? null);
    setValue(rule ? String(rule.current.value || (rule.unit === "per_100" ? 1 : rule.min)) : "");
    setActive(rule?.current.active ?? true);
    setNote("");
    setErrors({});
  }

  async function submit() {
    if (!rule) return;
    const v = Number(value);
    const found: typeof errors = {};
    if (!value.trim() || !Number.isFinite(v)) found.value = "Enter a number.";
    else if (active && !unlimited && (v < rule.min || v > rule.max))
      found.value = `Admins can set ${rule.min}–${rule.max}. More needs a Super Admin.`;
    if (note.trim().length < 5) found.note = "Say why you're changing it (at least 5 characters).";
    setErrors(found);
    if (found.value) return focusById("rule-value");
    if (found.note) return focusById("rule-note");
    setBusy(true);
    try {
      await updateRule(rule.key, { value: v, active, note });
      toast.success(`${rule.name} updated — applies from now on.`);
      onClose();
    } catch (error) {
      const first = error instanceof ApiError ? error.firstField : null;
      if (first) {
        setErrors({ [first[0] === "note" ? "note" : "value"]: first[1] });
        focusById(first[0] === "note" ? "rule-note" : "rule-value");
      } else toast.error(error instanceof Error ? error.message : "Couldn't update the rule.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={rule !== null} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="rounded-xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit “{rule?.name}”</DialogTitle>
          <DialogDescription>
            Changes apply to activity from now on. Points already earned stay as they are.
          </DialogDescription>
        </DialogHeader>
        {rule ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-3">
              <div>
                <label htmlFor="rule-active" className="text-sm font-medium">
                  Rule is on
                </label>
                <p className="text-xs text-muted-foreground">
                  Turn off to pause earning for this activity.
                </p>
              </div>
              <Switch id="rule-active" checked={active} onCheckedChange={setActive} />
            </div>
            <FormField
              id="rule-value"
              label={rule.unit === "per_100" ? "Points per PKR 100 paid" : "Points awarded"}
              required
              error={errors.value}
              hint={`${unlimited ? "Super Admin — any value" : `Admin range ${rule.min}–${rule.max}`}${rule.unit === "per_100" ? " (steps of 0.1)" : ""}`}
            >
              <Input
                {...inputA11y("rule-value", errors.value)}
                inputMode="decimal"
                value={value}
                disabled={!active}
                onChange={(e) => {
                  setValue(e.target.value);
                  setErrors((x) => ({ ...x, value: undefined }));
                }}
              />
            </FormField>
            <FormField id="rule-note" label="Reason for the change" required error={errors.note}>
              <Textarea
                id="rule-note"
                rows={2}
                maxLength={200}
                value={note}
                aria-invalid={Boolean(errors.note)}
                className={cn(errors.note && "border-destructive")}
                onChange={(e) => {
                  setNote(e.target.value);
                  setErrors((x) => ({ ...x, note: undefined }));
                }}
                placeholder="e.g. Double points for the October intake"
              />
            </FormField>
          </div>
        ) : null}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Save rule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EarningRulesPage() {
  const q = useEarnRules();
  const options = useLoyaltyOptions().data;
  const canEdit = options?.can.edit ?? false;
  const unlimited = options?.limits.adjust === null;
  const [editing, setEditing] = useState<RuleView | null>(null);
  const [historyOpen, setHistoryOpen] = useState<EarnKey | null>(null);

  return (
    <PageContainer>
      <PageHeader
        title="Earning rules"
        description="How many points students get for each activity. Changes apply from the moment you save."
      />
      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState onRetry={q.refetch} />
        </div>
      ) : q.loading || !q.data ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2" aria-busy="true">
          {[0, 1, 2].map((k) => (
            <Skeleton key={k} className="h-56 rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {q.data.map((rule) => {
              const Icon = RULE_ICON[rule.key];
              const on = rule.current.active;
              return (
                <section
                  key={rule.key}
                  aria-labelledby={`rule-${rule.key}`}
                  className="flex flex-col rounded-xl border border-border bg-card p-5 shadow-card"
                >
                  <div className="flex items-start gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
                      <Icon className="size-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 id={`rule-${rule.key}`} className="font-semibold">
                          {rule.name}
                        </h2>
                        <ToneBadge
                          label={on ? "Active" : "Paused"}
                          tone={on ? "success" : "neutral"}
                        />
                      </div>
                      <p className="text-sm text-muted-foreground">{rule.description}</p>
                    </div>
                    {canEdit ? (
                      <Button variant="outline" size="sm" onClick={() => setEditing(rule)}>
                        <Pencil className="size-3.5" />
                        Edit
                      </Button>
                    ) : null}
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-3 rounded-lg border border-border bg-surface/50 p-3">
                    <div>
                      <p className="text-xs text-muted-foreground">Currently</p>
                      <p
                        className={cn(
                          "tabular text-lg font-semibold",
                          !on && "text-muted-foreground",
                        )}
                      >
                        {on ? valueText(rule, rule.current.value) : "Paused"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Last 30 days</p>
                      <p className="tabular text-lg font-semibold">
                        {formatNumber(rule.last30.points)} pts
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {rule.last30.events} {rule.last30.events === 1 ? "time" : "times"}
                      </p>
                    </div>
                  </div>
                  <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <CheckCircle2 className="size-3.5" />
                    Since {formatDay(rule.current.from ?? "")} · {rule.current.by}
                    {rule.current.note ? ` · ${rule.current.note}` : ""}
                  </p>
                  <div className="mt-auto pt-3">
                    <button
                      type="button"
                      aria-expanded={historyOpen === rule.key}
                      onClick={() => setHistoryOpen((k) => (k === rule.key ? null : rule.key))}
                      className="inline-flex items-center gap-1.5 rounded-sm text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <History className="size-3.5" />
                      {historyOpen === rule.key
                        ? "Hide history"
                        : `History (${rule.versions.length})`}
                    </button>
                    {historyOpen === rule.key ? (
                      <ol className="mt-2 space-y-2 border-l border-border pl-3">
                        {rule.versions.map((v, i) => (
                          <li key={`${v.from}-${i}`} className="text-xs">
                            <span className="font-medium">
                              {v.active ? valueText(rule, v.value) : "Paused"}
                            </span>
                            <span className="text-muted-foreground">
                              {" "}
                              · from {formatDay(v.from ?? "")} · {v.by}
                            </span>
                            {v.note ? <p className="text-muted-foreground">{v.note}</p> : null}
                          </li>
                        ))}
                      </ol>
                    ) : null}
                  </div>
                </section>
              );
            })}
          </div>
          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            Each rule has a range Admins can set. Values outside it, tier thresholds and points
            expiry are set by a Super Admin. Referral rewards are affiliate commissions, not points.
          </p>
        </div>
      )}
      <RuleDialog rule={editing} unlimited={unlimited} onClose={() => setEditing(null)} />
    </PageContainer>
  );
}
