import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
import { AlertCircle, ArrowLeft, Check, CircleCheck, KeyRound, Link2, Loader2, Percent, ShieldCheck, Sparkles, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import type { ApiPartnerType, CreateAffiliateInput } from "@/api/affiliates";
import { apiErrorMessage, apiFieldErrors, useAffiliateMutations } from "@/hooks/useAffiliates";
import { useCan } from "@/hooks/useCan";

import { cn } from "@/lib/utils";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { ChoiceChips, FormField, FormSection } from "../common/FormBits";
import { focusById, inputA11y } from "../common/formUtils";
import { CopyButton } from "./AffiliateBits";
import { partnerLink } from "./useAffiliateActions";

interface Values {
  name: string;
  email: string;
  phone: string;
  city: string;
  website: string;
  partnerType: ApiPartnerType;
  rateMode: "course" | "custom";
  rate: string;
  referralCode: string;
  status: "active" | "pending";
  temporaryPassword: string;
  notes: string;
}
type Errors = Partial<Record<keyof Values | "form", string | undefined>>;

const EMPTY: Values = {
  name: "",
  email: "",
  phone: "",
  city: "",
  website: "",
  partnerType: "individual",
  rateMode: "course",
  rate: "",
  referralCode: "",
  status: "active",
  temporaryPassword: "",
  notes: "",
};

const SECTIONS = [
  { id: "details", label: "Affiliate details", keys: ["name", "email", "phone", "city", "website", "partnerType"] },
  { id: "commission", label: "Commission rate", keys: ["rate"] },
  { id: "code", label: "Referral code", keys: ["referralCode"] },
  { id: "status", label: "Status & sign-in", keys: ["status", "temporaryPassword"] },
] as const;

const fieldId = (key: string) => (key === "status" ? "af-status" : key === "commissionRate" ? "af-rate" : `af-${key}`);
const suggestCode = (name: string) => {
  const base = (name.trim().split(/\s+/)[0] ?? "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 8);
  return base.length >= 3 ? `${base}${Math.floor(10 + Math.random() * 90)}` : "";
};

/** Staff onboarding: creates the login (role affiliate) and the affiliate record in MySQL. */
export function AddAffiliatePage() {
  const navigate = useNavigate();
  const can = useCan();
  const canApprove = can("affiliates.approve");
  const { create } = useAffiliateMutations();
  const start = useRef<Values>({ ...EMPTY, status: canApprove ? "active" : "pending" });
  const [values, setValues] = useState<Values>(start.current);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [codeTouched, setCodeTouched] = useState(false);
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

  function set<K extends keyof Values>(key: K, value: Values[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  }

  function setName(name: string) {
    set("name", name);
    if (!codeTouched) setValues((prev) => ({ ...prev, referralCode: suggestCode(name) }));
  }

  function validate(): Errors {
    const e: Errors = {};
    if (values.name.trim().length < 3) e.name = "Enter the full name (at least 3 characters).";
    if (!/^\S+@\S+\.\S+$/.test(values.email.trim())) e.email = "Enter a valid email address.";
    if (values.phone.replace(/\D/g, "").length < 10) e.phone = "Enter a valid phone number, e.g. +92 300 1234567.";
    if (values.rateMode === "custom") {
      const r = Number(values.rate);
      if (!values.rate.trim() || Number.isNaN(r) || r < 0 || r > 100) e.rate = "Enter a rate between 0 and 100%.";
    }
    if (values.referralCode && !/^[A-Z0-9]{4,16}$/.test(values.referralCode)) e.referralCode = "Use 4–16 letters and numbers.";
    return e;
  }

  async function save(addAnother: boolean) {
    const found = validate();
    setErrors(found);
    const first = SECTIONS.flatMap((s) => s.keys).find((key) => found[key]);
    if (first) {
      focusById(fieldId(first));
      toast.error("Please fix the highlighted fields.");
      return;
    }
    setSaving(true);
    try {
      const body: CreateAffiliateInput = {
        name: values.name.trim(),
        email: values.email.trim().toLowerCase(),
        phone: values.phone.trim(),
        city: values.city.trim(),
        website: values.website.trim(),
        partnerType: values.partnerType,
        commissionRate: values.rateMode === "custom" ? Number(values.rate) : null,
        status: values.status,
        notes: values.notes.trim(),
        ...(values.referralCode ? { referralCode: values.referralCode } : {}),
        ...(values.temporaryPassword ? { temporaryPassword: values.temporaryPassword } : {}),
      };
      const detail = await create(body);
      const a = detail.affiliate;
      if (addAnother) {
        toast.success(`${a.name} was added (${a.id}, code ${a.code}).`);
        start.current = { ...EMPTY, rateMode: values.rateMode, rate: values.rate, status: values.status };
        setValues(start.current);
        setCodeTouched(false);
        window.scrollTo({ top: 0, behavior: "smooth" });
        focusById(fieldId("name"));
      } else {
        toast.success(`${a.name} was added${a.status === "pending" ? " as pending approval" : ""}.`);
        leaving.current = true;
        await navigate({ to: "/admin/affiliates/$id", params: { id: a.id } });
      }
    } catch (error) {
      const fields = apiFieldErrors(error);
      if (Object.keys(fields).length) {
        const mapped: Errors = {};
        for (const [k, v] of Object.entries(fields)) mapped[(k === "commissionRate" ? "rate" : k) as keyof Errors] = v;
        setErrors(mapped);
        setPendingFocus(Object.keys(mapped)[0] ?? null);
      } else {
        setErrors({ form: apiErrorMessage(error, "Something went wrong. Try again.") });
      }
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save(false);
  }

  const code = values.referralCode.trim().toUpperCase();
  const codeValid = /^[A-Z0-9]{4,16}$/.test(code);

  return (
    <PageContainer>
      <PageHeader
        title="Add affiliate"
        description="Create a partner account with a referral code."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link to="/admin/affiliates">
              <ArrowLeft className="size-4" />
              All affiliates
            </Link>
          </Button>
        }
      />

      <form onSubmit={handleSubmit} noValidate className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 space-y-5">
          {errors.form ? (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive-soft px-4 py-3 text-sm font-medium text-destructive">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              {errors.form}
            </div>
          ) : null}

          <fieldset disabled={saving} className="space-y-5">
            <FormSection id="details" icon={<UserRound className="size-4" />} title="Affiliate details" description="A person or an organisation that will refer students.">
              <FormField id="af-name" label="Name" required error={errors.name} hint="Full name, or the organisation's name." className="sm:col-span-2">
                <Input {...inputA11y("af-name", errors.name)} autoComplete="organization" maxLength={120} value={values.name} onChange={(e) => setName(e.target.value)} placeholder="Karachi Skills Network" />
              </FormField>
              <FormField id="af-email" label="Email" required error={errors.email} hint="They sign in to the partner portal with this.">
                <Input {...inputA11y("af-email", errors.email)} type="email" autoComplete="email" maxLength={190} value={values.email} onChange={(e) => set("email", e.target.value)} placeholder="partner@example.com" />
              </FormField>
              <FormField id="af-phone" label="Phone" required error={errors.phone} hint="Include the country code.">
                <Input {...inputA11y("af-phone", errors.phone)} type="tel" autoComplete="tel" maxLength={20} value={values.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+92 300 1234567" />
              </FormField>
              <FormField id="af-city" label="City" error={errors.city}>
                <Input {...inputA11y("af-city", errors.city)} maxLength={80} value={values.city} onChange={(e) => set("city", e.target.value)} placeholder="Lahore" />
              </FormField>
              <FormField id="af-website" label="Website or channel" error={errors.website}>
                <Input {...inputA11y("af-website", errors.website)} maxLength={255} value={values.website} onChange={(e) => set("website", e.target.value)} placeholder="instagram.com/partner" />
              </FormField>
              <div className="sm:col-span-2">
                <ChoiceChips<ApiPartnerType>
                  id="af-partnerType"
                  label="Partner type"
                  value={values.partnerType}
                  onChange={(v) => set("partnerType", v)}
                  options={[
                    { value: "individual", label: "Individual" },
                    { value: "influencer", label: "Influencer" },
                    { value: "agency", label: "Agency" },
                    { value: "corporate", label: "Corporate" },
                  ]}
                />
              </div>
            </FormSection>

            <FormSection id="commission" icon={<Percent className="size-4" />} title="Commission rate" description="Saved on the affiliate as configuration for the Commissions module." grid={false}>
              <ChoiceChips<Values["rateMode"]>
                id="af-rateMode"
                label="Rate"
                value={values.rateMode}
                onChange={(mode) => {
                  set("rateMode", mode);
                  setErrors((prev) => ({ ...prev, rate: undefined }));
                }}
                options={[
                  { value: "course", label: "Course rates", description: "Each course's own rate" },
                  { value: "custom", label: "Custom rate", description: "One rate on every course" },
                ]}
              />
              {values.rateMode === "custom" ? (
                <FormField id="af-rate" label="Custom rate (%)" required error={errors.rate} hint="Admins can set up to 15%; higher rates need a Super Admin.">
                  <div className="relative w-40">
                    <Input
                      {...inputA11y("af-rate", errors.rate)}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      max={100}
                      step={0.5}
                      value={values.rate}
                      onChange={(e) => set("rate", e.target.value)}
                      placeholder="12"
                      className={cn("h-10 pr-8", errors.rate && "border-destructive")}
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
                  </div>
                </FormField>
              ) : null}
              <p className="rounded-lg border border-border bg-surface/60 px-3 py-2.5 text-xs text-muted-foreground">The rate is a base rate — custom commission rules can override it, and earned commissions keep the rate they were earned under.</p>
            </FormSection>

            <FormSection id="code" icon={<Link2 className="size-4" />} title="Referral code" description="Learners can enter it at sign-up, and it works as a referral link." grid={false}>
              <FormField
                id="af-referralCode"
                label="Partner code"
                error={errors.referralCode}
                hint={codeValid ? <span className="inline-flex items-center gap-1 text-success"><Check className="size-3.5" /> Looks good — uniqueness is checked when you save.</span> : "Optional — 4–16 letters and numbers. Generated from the name if left empty."}
              >
                <div className="flex gap-2">
                  <Input
                    {...inputA11y("af-referralCode", errors.referralCode)}
                    className={cn("h-10 max-w-60 font-mono uppercase", errors.referralCode && "border-destructive")}
                    maxLength={16}
                    autoComplete="off"
                    spellCheck={false}
                    value={values.referralCode}
                    onChange={(e) => {
                      setCodeTouched(true);
                      set("referralCode", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""));
                    }}
                    placeholder="KARACHI24"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10"
                    disabled={values.name.trim().length < 3}
                    onClick={() => {
                      setCodeTouched(false);
                      set("referralCode", suggestCode(values.name));
                    }}
                  >
                    <Sparkles className="size-4" />
                    Generate
                  </Button>
                </div>
              </FormField>
              {codeValid ? (
                <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface/60 p-3 sm:flex-row sm:items-center">
                  <code className="min-w-0 flex-1 truncate text-sm">{partnerLink(code)}</code>
                  <CopyButton value={partnerLink(code)} label="Copy link" toastText="Link copied." />
                </div>
              ) : null}
            </FormSection>

            <FormSection id="status" icon={<ShieldCheck className="size-4" />} title="Status & sign-in" description="Active affiliates can start referring straight away." grid={false}>
              <ChoiceChips<Values["status"]>
                id="af-status"
                label="Status"
                value={values.status}
                onChange={(status) => set("status", status)}
                options={
                  canApprove
                    ? [
                        { value: "active", label: "Active", description: "Links work immediately" },
                        { value: "pending", label: "Pending approval", description: "Review before activating" },
                      ]
                    : [{ value: "pending", label: "Pending approval", description: "An approver activates it" }]
                }
              />
              <FormField
                id="af-temporaryPassword"
                label="Temporary password"
                error={errors.temporaryPassword}
                hint="Optional. Share it with the affiliate — they must change it at first sign-in. Leave empty to set it later with a password reset."
              >
                <div className="relative max-w-sm">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    {...inputA11y("af-temporaryPassword", errors.temporaryPassword)}
                    type="password"
                    autoComplete="new-password"
                    maxLength={128}
                    value={values.temporaryPassword}
                    onChange={(e) => set("temporaryPassword", e.target.value)}
                    className={cn("h-10 pl-9", errors.temporaryPassword && "border-destructive")}
                  />
                </div>
              </FormField>
              <FormField id="af-notes" label="Internal notes" error={errors.notes} hint="Visible to staff only.">
                <Textarea id="af-notes" rows={3} maxLength={2000} value={values.notes} onChange={(e) => set("notes", e.target.value)} />
              </FormField>
            </FormSection>
          </fieldset>
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-xl border border-border bg-card p-4 shadow-card">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Sections</p>
            <ol className="mb-4 space-y-0.5">
              {SECTIONS.map((section) => {
                const hasError = section.keys.some((key) => errors[key]);
                const complete =
                  section.id === "details"
                    ? values.name.trim() !== "" && values.email.trim() !== "" && values.phone.trim() !== ""
                    : section.id === "commission"
                      ? values.rateMode === "course" || values.rate.trim() !== ""
                      : section.id === "code"
                        ? codeValid || code === ""
                        : true;
                return (
                  <li key={section.id}>
                    <a
                      href={`#${section.id}`}
                      className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground outline-none transition-colors hover:bg-surface hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      <span
                        className={cn(
                          "grid size-4 shrink-0 place-items-center rounded-full border",
                          hasError ? "border-destructive bg-destructive text-destructive-foreground" : complete ? "border-success bg-success text-success-foreground" : "border-border",
                        )}
                        aria-hidden="true"
                      >
                        {hasError ? <span className="text-[10px] font-bold">!</span> : complete ? <Check className="size-3" /> : null}
                      </span>
                      {section.label}
                    </a>
                  </li>
                );
              })}
            </ol>
            <dl className="mb-4 space-y-2 rounded-lg bg-surface/60 p-3 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Commission</dt>
                <dd className="font-medium">{values.rateMode === "course" ? "Course rates" : values.rate ? `${values.rate}%` : "—"}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Code</dt>
                <dd className="truncate font-mono font-medium">{code || "Generated"}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Starts as</dt>
                <dd className="font-medium">
                  {values.status === "active" ? (
                    <span className="inline-flex items-center gap-1 text-success">
                      <CircleCheck className="size-3.5" />
                      Active
                    </span>
                  ) : (
                    "Pending approval"
                  )}
                </dd>
              </div>
            </dl>
            <div className="space-y-2">
              <Button type="submit" className="w-full" disabled={saving}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                Add affiliate
              </Button>
              <Button type="button" variant="outline" className="w-full" disabled={saving} onClick={() => void save(true)}>
                Save &amp; add another
              </Button>
              <Button asChild type="button" variant="ghost" className="w-full">
                <Link to="/admin/affiliates">Cancel</Link>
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
          description="You've started adding an affiliate. If you leave now, it won't be saved."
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
