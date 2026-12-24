import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Gift,
  Loader2,
  Mail,
  Phone,
  ShieldCheck,
  Ticket,
  UserRound,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
  getRememberedReferralCode,
  lookupReferralCode,
  registerStudent,
  rememberReferralCode,
  type ReferralInfo,
  type StudentSession,
} from "@/lib/studentAuth";
import { cn } from "@/lib/utils";
import { passwordStrength } from "../../admin/profile/profileMeta";
import { LoginInput } from "../LoginInput";
import { PasswordInput } from "../PasswordInput";
import { usePasswordPolicy, usePublicSettings } from "@/hooks/useAccountSettings";
import { SignupClosed } from "../SignupClosed";
import type { PasswordPolicy } from "@/api/auth";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NAME_PATTERN = /^[\p{L}][\p{L} .'-]*$/u;

interface Form {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  password: string;
  confirm: string;
  agree: boolean;
}
type Errors = Partial<Record<keyof Form, string>>;
const ORDER: (keyof Form)[] = [
  "firstName",
  "lastName",
  "email",
  "phone",
  "password",
  "confirm",
  "agree",
];
const fid = (k: keyof Form) => `reg-${k}`;

function validate(f: Form, policy: PasswordPolicy): Errors {
  const e: Errors = {};
  for (const [k, label] of [
    ["firstName", "First name"],
    ["lastName", "Last name"],
  ] as const) {
    const v = f[k].trim();
    if (!v) e[k] = `${label} is required.`;
    else if (v.length > 40) e[k] = `Keep your ${label.toLowerCase()} under 40 characters.`;
    else if (!NAME_PATTERN.test(v)) e[k] = `Use letters only in your ${label.toLowerCase()}.`;
  }
  if (!f.email.trim()) e.email = "Email is required.";
  else if (!EMAIL_PATTERN.test(f.email.trim())) e.email = "Please enter a valid email address.";
  const digits = f.phone.replace(/\D/g, "");
  if (!f.phone.trim()) e.phone = "Phone number is required.";
  else if (!/^\+?[\d\s()-]+$/.test(f.phone) || digits.length < 10 || digits.length > 15)
    e.phone = "Enter a valid phone number, e.g. +92 300 1234567.";
  if (!f.password) e.password = "Password is required.";
  else if (passwordStrength(f.password, policy).checks.some((c) => !c.ok))
    e.password = "Your password needs to meet all the requirements below.";
  if (!f.confirm) e.confirm = "Please confirm your password.";
  else if (f.confirm !== f.password) e.confirm = "The passwords don't match.";
  if (!f.agree) e.agree = "Please agree to the Terms and Privacy Policy to continue.";
  return e;
}

const POLICY = {
  terms: {
    title: "Terms of Use",
    body: "Your account is personal to you. Course content is for your own learning and can't be shared or resold. Refunds are available within 14 days of enrolling. The full terms will be published when account services go live.",
  },
  privacy: {
    title: "Privacy Policy",
    body: "We use your details to run your account, issue certificates and support you. We never sell your data, and you control who sees your profile in Settings. The full policy will be published when account services go live.",
  },
} as const;

function ReferralCard({ info, onRemove }: { info: ReferralInfo; onRemove: () => void }) {
  return (
    <div
      className="flex items-start gap-3 rounded-xl border border-primary/25 bg-primary-soft/50 p-3.5"
      role="status"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
        <Gift className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
          Referral Code
        </p>
        <p className="font-mono text-sm font-semibold tracking-wider text-primary">{info.code}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          You were referred by {info.referrer === "affiliate" ? "a TST partner" : "a member"}. It's
          linked to your account when you sign up.
        </p>
      </div>
      <button
        type="button"
        onClick={onRemove}
        aria-label="Remove referral code"
        className="rounded p-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}

function ReferralEntry({ onApply }: { onApply: (info: ReferralInfo) => void }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-sm text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
      >
        <Ticket className="size-3.5" />
        Have a referral code?
      </button>
    );
  const apply = async () => {
    if (checking) return;
    setChecking(true);
    const info = await lookupReferralCode(code);
    setChecking(false);
    if (!info) {
      setError("That code isn't valid. Check it and try again.");
      return;
    }
    rememberReferralCode(info.code);
    onApply(info);
  };
  return (
    <div className="space-y-1.5">
      <label htmlFor="reg-referral" className="text-xs font-medium">
        Referral code
      </label>
      <div className="flex gap-2">
        <Input
          id="reg-referral"
          value={code}
          autoFocus
          onChange={(e) => {
            setCode(e.target.value.toUpperCase());
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void apply();
            }
          }}
          placeholder="e.g. AMIN2026"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "reg-referral-error" : undefined}
          className={cn("h-10 font-mono uppercase", error && "border-destructive")}
        />
        <Button
          type="button"
          variant="outline"
          className="h-10"
          onClick={() => void apply()}
          disabled={checking}
        >
          {checking ? <Loader2 className="size-4 animate-spin" /> : null}
          Apply
        </Button>
      </div>
      {error ? (
        <p id="reg-referral-error" role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Success({
  session,
  referral,
}: {
  session: StudentSession;
  referral: ReferralInfo | null;
}) {
  const navigate = useNavigate();
  return (
    <div className="w-full max-w-md text-center" role="status">
      <span className="mx-auto grid size-14 place-items-center rounded-full bg-success-soft text-success">
        <CheckCircle2 className="size-7" />
      </span>
      <h1 className="mt-5 text-2xl font-semibold tracking-[-0.02em]">
        Account created successfully.
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Welcome to TST, {session.name.split(" ")[0]}.
        {session.studentId ? (
          <>
            {" "}
            Your learner ID is{" "}
            <span className="font-mono font-medium text-foreground">{session.studentId}</span>.
          </>
        ) : null}
      </p>
      {referral ? (
        <p className="mx-auto mt-4 max-w-xs rounded-lg bg-primary-soft/60 px-3 py-2 text-xs text-primary">
          Referral code {referral.code} applied.
        </p>
      ) : null}
      <Button
        size="lg"
        className="mt-6 h-11 w-full"
        autoFocus
        onClick={() => void navigate({ to: "/student/dashboard" })}
      >
        Continue to Dashboard
        <ArrowRight className="size-4" />
      </Button>
    </div>
  );
}

export function StudentRegisterForm({ refCode }: { refCode: string | undefined }) {
  const [form, setForm] = useState<Form>({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    password: "",
    confirm: "",
    agree: false,
  });
  const [errors, setErrors] = useState<Errors>({});
  const [tried, setTried] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<StudentSession | null>(null);
  const [policy, setPolicy] = useState<keyof typeof POLICY | null>(null);
  const [referral, setReferral] = useState<ReferralInfo | null>(null);

  // A referral link (?ref=CODE) wins; otherwise use a code remembered earlier in the visit.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const fromLink = refCode ? await lookupReferralCode(refCode) : null;
      if (cancelled) return;
      if (fromLink) {
        rememberReferralCode(fromLink.code);
        setReferral(fromLink);
        return;
      }
      const remembered = getRememberedReferralCode();
      const info = remembered ? await lookupReferralCode(remembered) : null;
      if (!cancelled && info) setReferral(info);
    })();
    return () => {
      cancelled = true;
    };
  }, [refCode]);

  const pwPolicy = usePasswordPolicy();
  const publicSettings = usePublicSettings();
  const [closedNow, setClosedNow] = useState(false);
  const closed = closedNow || publicSettings.data?.learnerRegistration === false;
  const strength = passwordStrength(form.password, pwPolicy);
  const bar = ["bg-destructive", "bg-destructive", "bg-warning", "bg-primary", "bg-success"][
    strength.score
  ];

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    const next = { ...form, [k]: v };
    setForm(next);
    setFormError(null);
    if (tried) setErrors(validate(next, pwPolicy));
  };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    const found = validate(form, pwPolicy);
    setErrors(found);
    const first = ORDER.find((k) => found[k]);
    if (first) {
      document.getElementById(fid(first))?.focus();
      return;
    }
    setBusy(true);
    const result = await registerStudent({
      firstName: form.firstName,
      lastName: form.lastName,
      email: form.email,
      phone: form.phone,
      password: form.password,
      referralCode: referral?.code ?? null,
    });
    setBusy(false);
    if (!result.success) {
      if (result.code === "registration_closed") {
        setClosedNow(true);
        return;
      }
      setFormError(result.message);
      setErrors((x) => ({ ...x, email: " " }));
      requestAnimationFrame(() => document.getElementById(fid("email"))?.focus());
      return;
    }
    setDone(result.session);
  }

  if (done) return <Success session={done} referral={referral} />;

  if (closed)
    return (
      <SignupClosed
        title="Sign-up is unavailable right now"
        message="Creating a learner account online is switched off at the moment. If you already have an account, sign in as usual — or contact TST to enrol."
      />
    );

  return (
    <div className="w-full max-w-md">
      <p className="text-xs font-medium uppercase tracking-[0.08em] text-primary">New learner</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-foreground">
        Create Account
      </h1>
      <p className="mt-1.5 text-sm text-muted-foreground">
        Create your learner account and start your learning journey.
      </p>

      <div className="mt-6">
        {referral ? (
          <ReferralCard
            info={referral}
            onRemove={() => {
              rememberReferralCode(null);
              setReferral(null);
            }}
          />
        ) : (
          <ReferralEntry onApply={setReferral} />
        )}
      </div>

      <form
        className="mt-6 space-y-5"
        onSubmit={(e) => void onSubmit(e)}
        noValidate
        aria-busy={busy}
      >
        {formError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive-soft px-3 py-2.5 text-sm font-medium text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>
              {formError}{" "}
              <Link to="/login" className="underline underline-offset-2">
                Sign in instead
              </Link>
            </span>
          </div>
        ) : null}

        <fieldset className="space-y-4" disabled={busy}>
          <legend className="mb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            Personal information
          </legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <LoginInput
              id={fid("firstName")}
              label="First Name"
              icon={<UserRound className="size-4" />}
              autoComplete="given-name"
              placeholder="Ayesha"
              value={form.firstName}
              onChange={(e) => set("firstName", e.target.value)}
              error={errors.firstName}
            />
            <LoginInput
              id={fid("lastName")}
              label="Last Name"
              icon={<UserRound className="size-4" />}
              autoComplete="family-name"
              placeholder="Khan"
              value={form.lastName}
              onChange={(e) => set("lastName", e.target.value)}
              error={errors.lastName}
            />
          </div>
          <LoginInput
            id={fid("email")}
            label="Email"
            icon={<Mail className="size-4" />}
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={form.email}
            onChange={(e) => set("email", e.target.value)}
            error={errors.email?.trim() ? errors.email : undefined}
          />
          <LoginInput
            id={fid("phone")}
            label="Phone"
            icon={<Phone className="size-4" />}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="+92 300 1234567"
            value={form.phone}
            onChange={(e) => set("phone", e.target.value)}
            error={errors.phone}
          />
        </fieldset>

        <fieldset className="space-y-4" disabled={busy}>
          <legend className="mb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            Account
          </legend>
          <div className="space-y-2">
            <PasswordInput
              id={fid("password")}
              label="Password"
              autoComplete="new-password"
              placeholder="Create a password"
              value={form.password}
              onChange={(e) => set("password", e.target.value)}
              error={errors.password}
            />
            <div className="flex items-center gap-2" aria-hidden={!form.password}>
              <div className="grid flex-1 grid-cols-4 gap-1">
                {[1, 2, 3, 4].map((i) => (
                  <span
                    key={i}
                    className={cn(
                      "h-1 rounded-full transition-colors",
                      form.password && i <= strength.score ? bar : "bg-muted",
                    )}
                  />
                ))}
              </div>
              <span className="w-12 text-right text-xs font-medium" aria-live="polite">
                {strength.label}
              </span>
            </div>
            <ul className="grid gap-1 text-xs sm:grid-cols-2" aria-label="Password requirements">
              {strength.checks.map((c) => (
                <li
                  key={c.id}
                  className={cn(
                    "flex items-center gap-1.5",
                    c.ok ? "text-success" : "text-muted-foreground",
                  )}
                >
                  {c.ok ? (
                    <CheckCircle2 className="size-3.5" />
                  ) : (
                    <span className="grid size-3.5 place-items-center">
                      <span className="size-1.5 rounded-full bg-current" />
                    </span>
                  )}
                  {c.label}
                </li>
              ))}
            </ul>
          </div>
          <PasswordInput
            id={fid("confirm")}
            label="Confirm Password"
            autoComplete="new-password"
            placeholder="Enter your password again"
            value={form.confirm}
            onChange={(e) => set("confirm", e.target.value)}
            error={errors.confirm}
          />
        </fieldset>

        <div className="space-y-1.5">
          <label
            htmlFor={fid("agree")}
            className="flex cursor-pointer items-start gap-2.5 text-sm text-muted-foreground"
          >
            <Checkbox
              id={fid("agree")}
              checked={form.agree}
              disabled={busy}
              onCheckedChange={(v) => set("agree", Boolean(v))}
              aria-invalid={Boolean(errors.agree)}
              aria-describedby={errors.agree ? `${fid("agree")}-error` : undefined}
              className={cn("mt-0.5", errors.agree && "border-destructive")}
            />
            <span>
              I agree to the{" "}
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  setPolicy("terms");
                }}
                className="font-medium text-primary hover:underline"
              >
                Terms
              </button>{" "}
              and{" "}
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  setPolicy("privacy");
                }}
                className="font-medium text-primary hover:underline"
              >
                Privacy Policy
              </button>
            </span>
          </label>
          {errors.agree ? (
            <p
              id={`${fid("agree")}-error`}
              role="alert"
              className="text-xs font-medium text-destructive"
            >
              {errors.agree}
            </p>
          ) : null}
        </div>

        <Button type="submit" size="lg" className="h-11 w-full" disabled={busy}>
          {busy ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              Creating account...
            </>
          ) : (
            <>
              Create Account
              <ArrowRight className="size-4" />
            </>
          )}
        </Button>
      </form>

      <div className="mt-5 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
        <ShieldCheck className="size-3.5" />
        Protected learner access
      </div>

      <p className="mt-6 border-t border-border pt-5 text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link to="/login" className="font-medium text-primary hover:underline">
          Sign in
        </Link>
      </p>

      <Dialog open={policy !== null} onOpenChange={(o) => !o && setPolicy(null)}>
        <DialogContent className="sm:max-w-md">
          {policy ? (
            <>
              <DialogHeader>
                <DialogTitle>{POLICY[policy].title}</DialogTitle>
                <DialogDescription>Summary</DialogDescription>
              </DialogHeader>
              <p className="text-sm leading-relaxed text-muted-foreground">{POLICY[policy].body}</p>
              <DialogFooter>
                <Button onClick={() => setPolicy(null)}>Close</Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
