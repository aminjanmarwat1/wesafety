import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { affiliatesApi, type ApiPartnerType } from "@/api/affiliates";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiErrorMessage, apiFieldErrors } from "@/hooks/useAffiliates";
import { cn } from "@/lib/utils";
import { passwordStrength } from "../../admin/profile/profileMeta";
import { PasswordInput } from "../PasswordInput";
import { ApiError } from "@/api/client";
import { usePasswordPolicy, usePublicSettings } from "@/hooks/useAccountSettings";
import { SignupClosed } from "../SignupClosed";
import type { PasswordPolicy } from "@/api/auth";

const TYPES: { id: ApiPartnerType; label: string }[] = [
  { id: "individual", label: "Individual" },
  { id: "influencer", label: "Content creator" },
  { id: "agency", label: "Agency / firm" },
  { id: "corporate", label: "Corporate" },
];

interface Form {
  name: string;
  email: string;
  phone: string;
  city: string;
  website: string;
  partnerType: ApiPartnerType;
  pitch: string;
  password: string;
  confirm: string;
  acceptTerms: boolean;
}

function validate(f: Form, policy: PasswordPolicy): Record<string, string> {
  const e: Record<string, string> = {};
  if (f.name.trim().length < 3) e["name"] = "Enter your name or company name.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim()))
    e["email"] = "Please enter a valid email address.";
  const digits = f.phone.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15)
    e["phone"] = "Enter a valid phone number, e.g. +92 300 1234567.";
  if (passwordStrength(f.password, policy).checks.some((c) => !c.ok))
    e["password"] =
      "Your password needs at least 8 characters with upper and lower case letters, a number and a symbol.";
  if (f.confirm !== f.password) e["confirm"] = "The passwords don't match.";
  if (!f.acceptTerms) e["acceptTerms"] = "Accept the affiliate terms to apply.";
  return e;
}

/**
 * Public affiliate application (POST /api/affiliates/register). The account always starts
 * pending: it can't sign in or earn attribution until TST staff approve it.
 */
export function AffiliateApplyForm() {
  const policy = usePasswordPolicy();
  const publicSettings = usePublicSettings();
  const [closedNow, setClosedNow] = useState(false);
  const closed = closedNow || publicSettings.data?.affiliateApplications === false;
  const [form, setForm] = useState<Form>({
    name: "",
    email: "",
    phone: "",
    city: "",
    website: "",
    partnerType: "individual",
    pitch: "",
    password: "",
    confirm: "",
    acceptTerms: false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ name: string; email: string } | null>(null);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: "" }));
    setFormError(null);
  };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const found = validate(form, policy);
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(`aff-${first}`)?.focus();
      return;
    }
    setBusy(true);
    try {
      const { affiliate } = await affiliatesApi.register({
        name: form.name.trim(),
        email: form.email.trim().toLowerCase(),
        phone: form.phone.trim(),
        password: form.password,
        partnerType: form.partnerType,
        acceptTerms: true,
        ...(form.city.trim() ? { city: form.city.trim() } : {}),
        ...(form.website.trim() ? { website: form.website.trim() } : {}),
        ...(form.pitch.trim() ? { pitch: form.pitch.trim() } : {}),
      });
      setDone({ name: affiliate.name, email: affiliate.email });
    } catch (error) {
      if (error instanceof ApiError && error.code === "applications_closed") {
        setClosedNow(true);
        return;
      }
      setErrors(apiFieldErrors(error));
      setFormError(apiErrorMessage(error, "Couldn't send your application. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  if (closed)
    return (
      <SignupClosed
        title="Partner applications are closed"
        message="We're not taking new partner applications at the moment. Existing partners can sign in as usual — please contact TST if you'd like to work with us."
      />
    );

  if (done) {
    return (
      <div className="w-full max-w-md text-center" role="status">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-success-soft text-success">
          <CheckCircle2 className="size-7" />
        </span>
        <h1 className="mt-5 text-2xl font-semibold tracking-[-0.02em]">Application received</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Thanks, {done.name.split(" ")[0]}. Our partnerships team reviews every application. You'll
          be able to sign in with <span className="font-medium text-foreground">{done.email}</span>{" "}
          once it's approved.
        </p>
        <Button asChild size="lg" className="mt-6 h-11 w-full">
          <Link to="/login">Back to sign in</Link>
        </Button>
      </div>
    );
  }

  const field = (k: string) =>
    errors[k] ? (
      <p id={`aff-${k}-error`} role="alert" className="text-xs font-medium text-destructive">
        {errors[k]}
      </p>
    ) : null;
  const invalid = (k: string) => ({
    "aria-invalid": Boolean(errors[k]),
    "aria-describedby": errors[k] ? `aff-${k}-error` : undefined,
    className: cn("h-10", errors[k] && "border-destructive"),
  });

  return (
    <div className="w-full max-w-md">
      <p className="text-xs font-medium uppercase tracking-[0.08em] text-primary">
        Partner program
      </p>
      <h1 className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-foreground">
        Become an Affiliate
      </h1>
      <p className="mt-1.5 text-sm text-muted-foreground">
        Refer learners to TST courses with your own tracked links. Applications are reviewed by our
        team.
      </p>

      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => void onSubmit(e)}
        noValidate
        aria-busy={busy}
      >
        {formError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive-soft px-3 py-2.5 text-sm font-medium text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            {formError}
          </div>
        ) : null}

        <div className="space-y-1.5">
          <Label htmlFor="aff-name">Name or company</Label>
          <Input
            id="aff-name"
            autoComplete="name"
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
            {...invalid("name")}
          />
          {field("name")}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="aff-email">Email</Label>
            <Input
              id="aff-email"
              type="email"
              autoComplete="email"
              value={form.email}
              onChange={(e) => set("email", e.target.value)}
              {...invalid("email")}
            />
            {field("email")}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="aff-phone">Phone / WhatsApp</Label>
            <Input
              id="aff-phone"
              type="tel"
              autoComplete="tel"
              placeholder="+92 300 1234567"
              value={form.phone}
              onChange={(e) => set("phone", e.target.value)}
              {...invalid("phone")}
            />
            {field("phone")}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>Partner type</Label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {TYPES.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={form.partnerType === t.id}
                onClick={() => set("partnerType", t.id)}
                className={cn(
                  "rounded-lg border p-2 text-center text-xs font-medium transition-colors",
                  form.partnerType === t.id
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="aff-city">City (optional)</Label>
            <Input
              id="aff-city"
              autoComplete="address-level2"
              value={form.city}
              onChange={(e) => set("city", e.target.value)}
              {...invalid("city")}
            />
            {field("city")}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="aff-website">Website / channel (optional)</Label>
            <Input
              id="aff-website"
              type="url"
              placeholder="https://"
              value={form.website}
              onChange={(e) => set("website", e.target.value)}
              {...invalid("website")}
            />
            {field("website")}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="aff-pitch">How will you promote TST courses? (optional)</Label>
          <Textarea
            id="aff-pitch"
            rows={3}
            maxLength={2000}
            value={form.pitch}
            onChange={(e) => set("pitch", e.target.value)}
          />
          {field("pitch")}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <PasswordInput
            id="aff-password"
            label="Password"
            autoComplete="new-password"
            value={form.password}
            onChange={(e) => set("password", e.target.value)}
            error={errors["password"] || undefined}
            className="h-10"
          />
          <PasswordInput
            id="aff-confirm"
            label="Confirm password"
            autoComplete="new-password"
            value={form.confirm}
            onChange={(e) => set("confirm", e.target.value)}
            error={errors["confirm"] || undefined}
            className="h-10"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="aff-acceptTerms" className="flex items-start gap-2.5 text-sm">
            <Checkbox
              id="aff-acceptTerms"
              checked={form.acceptTerms}
              onCheckedChange={(v) => set("acceptTerms", v === true)}
              className="mt-0.5"
            />
            <span className="text-muted-foreground">
              I agree to the affiliate terms: honest promotion only, no self-referrals or paid
              traffic on TST's brand name.
            </span>
          </label>
          {field("acceptTerms")}
        </div>

        <Button type="submit" size="lg" className="h-11 w-full" disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          Submit application
        </Button>
        <p className="text-center text-sm text-muted-foreground">
          Already a partner?{" "}
          <Link to="/login" className="font-medium text-primary hover:underline">
            Sign in
          </Link>
        </p>
      </form>
    </div>
  );
}
