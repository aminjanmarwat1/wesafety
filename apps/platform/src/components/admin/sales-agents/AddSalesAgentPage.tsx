import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Loader2,
  ShieldCheck,
  Target,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useSalesAgentMutations } from "@/hooks/useAdminSalesAgents";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  ADMIN_MAX_AGENT_RATE,
  DEFAULT_AGENT_RATE,
  MIN_AGENT_RATE,
  REGIONS,
  parseNumber,
  validateAgentInput,
  type AgentInput,
  FieldError,
} from "@/api/salesAgents";
import { useSalesAgentOptions } from "@/hooks/useAdminSalesAgents";

import { ConfirmDialog } from "../common/ConfirmDialog";
import { ChoiceChips, FormField, FormSection } from "../common/FormBits";
import { focusById, inputA11y } from "../common/formUtils";
import { usePasswordPolicy } from "@/hooks/useAccountSettings";

type Errors = Partial<Record<keyof AgentInput, string | undefined>>;

const EMPTY: AgentInput = {
  name: "",
  email: "",
  phone: "",
  region: "",
  target: "",
  rate: String(DEFAULT_AGENT_RATE),
  status: "active",
  password: "",
};
const TARGET_PRESETS = [50_000, 75_000, 100_000, 150_000];

const SECTIONS = [
  { id: "details", label: "Agent details", keys: ["name", "email", "phone", "region", "password"] },
  { id: "targets", label: "Target & commission", keys: ["target", "rate"] },
  { id: "status", label: "Status", keys: ["status"] },
] as const;

const fieldId = (key: string) => (key === "status" ? "sa-status" : `sa-${key}`);

export function AddSalesAgentPage() {
  const policy = usePasswordPolicy();
  const navigate = useNavigate();
  const { create } = useSalesAgentMutations();
  const options = useSalesAgentOptions().data;
  const regions = options?.regions ?? REGIONS;
  const start = useRef<AgentInput>(EMPTY);
  const [values, setValues] = useState<AgentInput>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pendingFocus, setPendingFocus] = useState<string | null>(null);
  const leaving = useRef(false);

  useEffect(() => {
    if (pendingFocus && !saving) {
      focusById(fieldId(pendingFocus));
      setPendingFocus(null);
    }
  }, [pendingFocus, saving]);

  const dirty = JSON.stringify(values) !== JSON.stringify(start.current);
  const blocker = useBlocker({
    shouldBlockFn: () => dirty && !leaving.current,
    enableBeforeUnload: () => dirty && !leaving.current,
    withResolver: true,
  });

  function set<K extends keyof AgentInput>(key: K, value: AgentInput[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  }

  async function save(addAnother: boolean) {
    setFormError(null);
    const found = validateAgentInput(
      values,
      options?.maxRate ?? ADMIN_MAX_AGENT_RATE,
      policy.minLength,
    );
    setErrors(found);
    const first = SECTIONS.flatMap((s) => s.keys).find((key) => found[key]);
    if (first) {
      focusById(fieldId(first));
      toast.error("Please fix the highlighted fields.");
      return;
    }
    setSaving(true);
    try {
      const agent = await create(values);
      if (addAnother) {
        toast.success(`${agent.name} was added (${agent.id}).`);
        start.current = {
          ...EMPTY,
          region: values.region,
          target: values.target,
          rate: values.rate,
        };
        setValues(start.current);
        window.scrollTo({ top: 0, behavior: "smooth" });
        focusById(fieldId("name"));
      } else {
        toast.success(`${agent.name} joined the ${agent.region} sales team.`);
        leaving.current = true;
        await navigate({ to: "/admin/sales-agents/$id", params: { id: agent.id } });
      }
    } catch (error) {
      if (error instanceof FieldError) {
        setErrors({ [error.field]: error.message });
        setPendingFocus(error.field);
      } else
        setFormError(error instanceof Error ? error.message : "Something went wrong. Try again.");
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save(false);
  }

  const target = parseNumber(values.target);
  const rate = parseNumber(values.rate);
  const commissionAtTarget = target && rate ? Math.round((target * rate) / 100) : null;

  return (
    <PageContainer>
      <PageHeader
        title="Add sales agent"
        description="Create a sales team member with a monthly target and commission rate."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link to="/admin/sales-agents">
              <ArrowLeft className="size-4" />
              All sales agents
            </Link>
          </Button>
        }
      />

      <form
        onSubmit={handleSubmit}
        noValidate
        className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_280px]"
      >
        <div className="min-w-0 space-y-5">
          {formError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive-soft px-4 py-3 text-sm font-medium text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              {formError}
            </div>
          ) : null}

          <fieldset disabled={saving} className="space-y-5">
            <FormSection
              id="details"
              icon={<UserRound className="size-4" />}
              title="Agent details"
              description="Contact details and the region they cover."
            >
              <FormField
                id="sa-name"
                label="Full name"
                required
                error={errors.name}
                className="sm:col-span-2"
              >
                <Input
                  {...inputA11y("sa-name", errors.name)}
                  autoComplete="name"
                  maxLength={80}
                  value={values.name}
                  onChange={(e) => set("name", e.target.value)}
                  placeholder="Hamza Sheikh"
                />
              </FormField>
              <FormField id="sa-email" label="Work email" required error={errors.email}>
                <Input
                  {...inputA11y("sa-email", errors.email)}
                  type="email"
                  autoComplete="email"
                  maxLength={120}
                  value={values.email}
                  onChange={(e) => set("email", e.target.value)}
                  placeholder="name@tstpartner.com"
                />
              </FormField>
              <FormField id="sa-phone" label="Phone" required error={errors.phone}>
                <Input
                  {...inputA11y("sa-phone", errors.phone)}
                  type="tel"
                  autoComplete="tel"
                  maxLength={20}
                  value={values.phone}
                  onChange={(e) => set("phone", e.target.value)}
                  placeholder="+92 300 1234567"
                />
              </FormField>
              <FormField id="sa-region" label="Region" required error={errors.region}>
                <Select value={values.region} onValueChange={(v) => set("region", v)}>
                  <SelectTrigger
                    id="sa-region"
                    className={cn("h-10", errors.region && "border-destructive")}
                    aria-invalid={Boolean(errors.region)}
                    aria-describedby={errors.region ? "sa-region-error" : undefined}
                  >
                    <SelectValue placeholder="Choose a region" />
                  </SelectTrigger>
                  <SelectContent>
                    {regions.map((r) => (
                      <SelectItem key={r} value={r}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField
                id="sa-password"
                label="Temporary password"
                required
                error={errors.password}
                hint="They choose their own password when they first sign in."
              >
                <Input
                  {...inputA11y("sa-password", errors.password)}
                  type="password"
                  autoComplete="new-password"
                  maxLength={128}
                  value={values.password}
                  onChange={(e) => set("password", e.target.value)}
                />
              </FormField>
            </FormSection>

            <FormSection
              id="targets"
              icon={<Target className="size-4" />}
              title="Target & commission"
              description="What they should sell each month, and what they earn on it."
            >
              <FormField
                id="sa-target"
                label="Monthly revenue target (PKR)"
                required
                error={errors.target}
                hint={
                  target
                    ? `${formatCurrency(target)} a month · ${formatCurrency(target * 12, { compact: true })} a year`
                    : "Revenue from paid orders they close."
                }
                className="sm:col-span-2"
              >
                <Input
                  {...inputA11y("sa-target", errors.target)}
                  inputMode="numeric"
                  value={values.target}
                  onChange={(e) => set("target", e.target.value)}
                  placeholder="75,000"
                />
              </FormField>
              <div className="flex flex-wrap gap-2 sm:col-span-2" aria-label="Suggested targets">
                {TARGET_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => set("target", String(p))}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                      target === p
                        ? "border-primary/40 bg-primary-soft font-medium"
                        : "border-border text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {formatCurrency(p, { compact: true })}
                  </button>
                ))}
              </div>
              <FormField
                id="sa-rate"
                label="Commission rate (%)"
                required
                error={errors.rate}
                hint={`${MIN_AGENT_RATE}–${ADMIN_MAX_AGENT_RATE}%. Team default is ${DEFAULT_AGENT_RATE}%; higher needs a Super Admin.`}
              >
                <div className="relative w-40">
                  <Input
                    {...inputA11y("sa-rate", errors.rate)}
                    inputMode="decimal"
                    value={values.rate}
                    onChange={(e) => set("rate", e.target.value)}
                    className={cn("h-10 pr-8", errors.rate && "border-destructive")}
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                    %
                  </span>
                </div>
              </FormField>
              <div className="rounded-lg border border-border bg-surface/60 p-3 text-sm">
                <p className="text-xs text-muted-foreground">Commission at 100% of target</p>
                <p className="tabular mt-0.5 font-semibold">
                  {commissionAtTarget !== null
                    ? `${formatCurrency(commissionAtTarget)} / month`
                    : "—"}
                </p>
              </div>
            </FormSection>

            <FormSection
              id="status"
              icon={<ShieldCheck className="size-4" />}
              title="Status"
              description="Only active agents receive new leads."
              grid={false}
            >
              <ChoiceChips<AgentInput["status"]>
                id="sa-status"
                label="Status"
                value={values.status}
                onChange={(s) => set("status", s)}
                options={[
                  { value: "active", label: "Active", description: "Receives leads now" },
                  { value: "on_leave", label: "On leave", description: "Starts later" },
                  { value: "inactive", label: "Inactive", description: "No access yet" },
                ]}
              />
            </FormSection>
          </fieldset>
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-xl border border-border bg-card p-4 shadow-card">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Sections
            </p>
            <ol className="mb-4 space-y-0.5">
              {SECTIONS.map((section) => {
                const hasError = section.keys.some((key) => errors[key]);
                const complete = section.keys.every((key) => String(values[key]).trim() !== "");
                return (
                  <li key={section.id}>
                    <a
                      href={`#${section.id}`}
                      className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground outline-none transition-colors hover:bg-surface hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      <span
                        className={cn(
                          "grid size-4 shrink-0 place-items-center rounded-full border",
                          hasError
                            ? "border-destructive bg-destructive text-destructive-foreground"
                            : complete
                              ? "border-success bg-success text-success-foreground"
                              : "border-border",
                        )}
                        aria-hidden="true"
                      >
                        {hasError ? (
                          <span className="text-[10px] font-bold">!</span>
                        ) : complete ? (
                          <Check className="size-3" />
                        ) : null}
                      </span>
                      {section.label}
                    </a>
                  </li>
                );
              })}
            </ol>
            <div className="space-y-2">
              <Button type="submit" className="w-full" disabled={saving}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                Add sales agent
              </Button>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={saving}
                onClick={() => void save(true)}
              >
                Save &amp; add another
              </Button>
              <Button asChild type="button" variant="ghost" className="w-full">
                <Link to="/admin/sales-agents">Cancel</Link>
              </Button>
            </div>
            <p className="mt-3 text-center text-[11px] text-muted-foreground">
              <span className="text-destructive">*</span> Required fields
            </p>
          </div>
        </aside>

        <ConfirmDialog
          open={blocker.status === "blocked"}
          onOpenChange={(open) => {
            if (!open && blocker.status === "blocked") blocker.reset();
          }}
          title="Discard unsaved changes?"
          description="You've started adding a sales agent. If you leave now, it won't be saved."
          confirmLabel="Discard changes"
          destructive
          onConfirm={async () => {
            if (blocker.status === "blocked") blocker.proceed();
          }}
        />
      </form>
    </PageContainer>
  );
}
