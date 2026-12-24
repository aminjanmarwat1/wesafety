import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Crown, Loader2, Lock, RotateCcw, Save, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { ApiError } from "@/api/client";
import { useLoyaltyMutations, useLoyaltyOptions, useRewardSettings } from "@/hooks/useLoyalty";
import { formatNumber } from "@/lib/format";
import type { RewardSettingsView } from "@/api/loyalty";
import { FormField, FormSection } from "../common/FormBits";
import { focusById, inputA11y } from "../common/formUtils";
import { formatDay } from "../students/studentMeta";
import { TierBadge } from "./LoyaltyBits";

type Field = "minBalance" | "autoApproveUpTo" | "maxPerMonth";
const LIMITS: Record<Field, [number, number]> = {
  minBalance: [0, 1000],
  autoApproveUpTo: [0, 2000],
  maxPerMonth: [1, 10],
};

function RulesForm({ view, canEdit }: { view: RewardSettingsView; canEdit: boolean }) {
  const { saveRewardSettings } = useLoyaltyMutations();
  const initial = {
    minBalance: String(view.settings.minBalance),
    autoApproveUpTo: String(view.settings.autoApproveUpTo),
    maxPerMonth: String(view.settings.maxPerMonth),
  };
  const [saved, setSaved] = useState({ ...initial, physical: view.settings.physicalNeedsApproval });
  const [form, setForm] = useState({ ...initial, physical: view.settings.physicalNeedsApproval });
  const [errors, setErrors] = useState<Partial<Record<Field, string | undefined>>>({});
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);

  const setField = (k: Field, v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  async function save() {
    const found: typeof errors = {};
    for (const k of Object.keys(LIMITS) as Field[]) {
      const n = Number(form[k]);
      const [min, max] = LIMITS[k];
      if (!form[k].trim() || !Number.isInteger(n) || n < min || n > max)
        found[k] = `Enter a whole number from ${formatNumber(min)} to ${formatNumber(max)}.`;
    }
    setErrors(found);
    const first = (Object.keys(LIMITS) as Field[]).find((k) => found[k]);
    if (first) return focusById(first);
    setBusy(true);
    try {
      await saveRewardSettings({
        minBalance: Number(form.minBalance),
        autoApproveUpTo: Number(form.autoApproveUpTo),
        maxPerMonth: Number(form.maxPerMonth),
        physicalNeedsApproval: form.physical,
      });
      setSaved(form);
      toast.success("Reward rules saved.");
    } catch (error) {
      const first = error instanceof ApiError ? error.firstField : null;
      if (first) {
        setErrors({ [first[0]]: first[1] });
        focusById(first[0]);
      } else toast.error(error instanceof Error ? error.message : "Couldn't save the rules.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 pb-20">
      <fieldset disabled={!canEdit} className="contents">
        <FormSection
          id="redeeming"
          icon={<ShieldCheck className="size-4" />}
          title="Redeeming rewards"
          description="Apply to new redemption requests from members."
        >
          <FormField
            id="minBalance"
            label="Minimum balance to redeem (points)"
            required
            error={errors.minBalance}
            hint="Members need at least this many points before they can redeem anything."
          >
            <Input
              {...inputA11y("minBalance", errors.minBalance)}
              inputMode="numeric"
              value={form.minBalance}
              onChange={(e) => setField("minBalance", e.target.value)}
            />
          </FormField>
          <FormField
            id="maxPerMonth"
            label="Redemptions per member per month"
            required
            error={errors.maxPerMonth}
            hint="1–10"
          >
            <Input
              {...inputA11y("maxPerMonth", errors.maxPerMonth)}
              inputMode="numeric"
              value={form.maxPerMonth}
              onChange={(e) => setField("maxPerMonth", e.target.value)}
            />
          </FormField>
          <FormField
            id="autoApproveUpTo"
            label="Auto-approve digital rewards up to (points)"
            required
            error={errors.autoApproveUpTo}
            hint="Codes are issued instantly; pricier ones wait in Pending for review. 0 = review all."
          >
            <Input
              {...inputA11y("autoApproveUpTo", errors.autoApproveUpTo)}
              inputMode="numeric"
              value={form.autoApproveUpTo}
              onChange={(e) => setField("autoApproveUpTo", e.target.value)}
            />
          </FormField>
          <div className="flex items-start justify-between gap-4 rounded-lg border border-border p-3">
            <div>
              <label htmlFor="physical" className="text-sm font-medium">
                Review delivered rewards
              </label>
              <p className="text-xs text-muted-foreground">
                Rewards we ship (merchandise, printed guides) always go to Pending first.
              </p>
            </div>
            <Switch
              id="physical"
              checked={form.physical}
              onCheckedChange={(physical) => setForm((f) => ({ ...f, physical }))}
            />
          </div>
        </FormSection>
      </fieldset>

      <section
        aria-labelledby="tiers-title"
        className="rounded-xl border border-border bg-card shadow-card"
      >
        <div className="flex items-start gap-3 border-b border-border px-5 py-4">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
            <Crown className="size-4" />
          </span>
          <div>
            <h2 id="tiers-title" className="text-sm font-semibold">
              Tiers
            </h2>
            <p className="text-xs text-muted-foreground">
              Based on lifetime points. Rewards can require a minimum tier. Set by a Super Admin.
            </p>
          </div>
        </div>
        <ul className="grid grid-cols-2 gap-3 p-5 lg:grid-cols-4">
          {view.tiers.map((t) => (
            <li key={t.name} className="rounded-lg border border-border bg-surface/50 p-3">
              <TierBadge tier={t.name} />
              <p className="tabular mt-2 text-base font-semibold">
                {t.at ? `${formatNumber(t.at)}+ pts` : "From 0 pts"}
              </p>
              <p className="text-xs text-muted-foreground">{t.members} members</p>
            </li>
          ))}
        </ul>
      </section>

      <section
        aria-labelledby="locked-title"
        className="rounded-xl border border-border bg-card p-5 shadow-card"
      >
        <div className="mb-4 flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
            <Lock className="size-4" />
          </span>
          <div>
            <h2 id="locked-title" className="text-sm font-semibold">
              Programme limits
            </h2>
            <p className="text-xs text-muted-foreground">
              Managed by a Super Admin — shown for reference.
            </p>
          </div>
        </div>
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {view.locked.map((l) => (
            <div key={l.label} className="rounded-lg border border-border bg-surface/50 p-3">
              <dt className="text-xs text-muted-foreground">{l.label}</dt>
              <dd className="tabular mt-0.5 text-base font-semibold">{l.value}</dd>
              <dd className="mt-1 text-xs text-muted-foreground">{l.description}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="sticky bottom-0 z-10 -mx-4 border-t border-border bg-background/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border sm:shadow-card">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {dirty
              ? "You have unsaved changes."
              : view.settings.updatedAt
                ? `Last changed by ${view.settings.updatedBy} on ${formatDay(view.settings.updatedAt)}.`
                : "Programme launch settings."}
          </p>
          {canEdit ? (
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setForm(saved);
                  setErrors({});
                }}
                disabled={!dirty || busy}
              >
                <RotateCcw className="size-4" />
                Discard
              </Button>
              <Button size="sm" onClick={() => void save()} disabled={!dirty || busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                Save changes
              </Button>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">View only</p>
          )}
        </div>
      </div>
    </div>
  );
}

export function RewardRulesPage() {
  const q = useRewardSettings();
  const canEdit = useLoyaltyOptions().data?.can.edit ?? false;
  return (
    <PageContainer>
      <PageHeader
        title="Reward rules"
        description="Limits and approvals for redeeming rewards."
        actions={
          <Button asChild variant="outline" size="sm" className="h-9">
            <Link to="/admin/loyalty/rewards">
              <ArrowLeft className="size-4" />
              All rewards
            </Link>
          </Button>
        }
      />
      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState onRetry={q.refetch} />
        </div>
      ) : q.loading || !q.data ? (
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-64 rounded-xl" />
          <Skeleton className="h-40 rounded-xl" />
        </div>
      ) : (
        <RulesForm key={q.data.settings.updatedAt ?? "launch"} view={q.data} canEdit={canEdit} />
      )}
    </PageContainer>
  );
}
