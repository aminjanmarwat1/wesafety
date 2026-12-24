import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { BadgeCheck, Building2, CalendarDays, Copy, Loader2, Lock, Pencil, ShieldCheck, Smartphone, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import type { ApiPayoutMethod, UpdateMeInput } from "@/api/affiliates";
import { apiErrorMessage, apiFieldErrors, useAffiliateMutations, useMyAffiliate } from "@/hooks/useAffiliates";
import { formatCurrency, formatNumber, initials } from "@/lib/format";
import { AFFILIATE_STATUS } from "@/lib/referralMeta";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { ConfirmDialog } from "../../admin/common/ConfirmDialog";
import { FormField } from "../../admin/common/FormBits";
import { focusById, inputA11y } from "../../admin/common/formUtils";
import { shortDate } from "../commissions/commissionMeta";

type Errors = Record<string, string | undefined>;

const METHODS: { key: ApiPayoutMethod; label: string; icon: typeof Smartphone }[] = [
  { key: "bank_transfer", label: "Bank transfer", icon: Building2 },
  { key: "jazzcash", label: "JazzCash", icon: Smartphone },
  { key: "easypaisa", label: "Easypaisa", icon: Smartphone },
];

interface FormState {
  name: string;
  phone: string;
  city: string;
  website: string;
  payout: { method: ApiPayoutMethod | ""; bank: string; accountTitle: string; account: string };
}

function copyCode(code: string) {
  void navigator.clipboard?.writeText(code);
  toast.success(`Referral code ${code} copied.`);
}

function Card({ id, title, description, icon, children }: { id: string; title: string; description: string; icon: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-xl border border-border bg-card shadow-card">
      <div className="flex items-start gap-3 border-b border-border px-5 py-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">{icon}</span>
        <div className="min-w-0">
          <h2 id={id} className="text-sm font-semibold">
            {title}
          </h2>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
      </div>
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 font-medium sm:text-right">{children}</dd>
    </div>
  );
}

/** The signed-in affiliate's own record (MySQL). Status, tier, commission rate and code are set by TST. */
export function ProfilePage() {
  const q = useMyAffiliate();
  const me = q.data;
  const a = me?.affiliate;
  const { updateMe } = useAffiliateMutations();
  const [form, setForm] = useState<FormState | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const editing = form !== null;

  const initial = (): FormState | null =>
    a
      ? {
          name: a.name,
          phone: a.phone ?? "",
          city: a.city ?? "",
          website: a.website ?? "",
          payout: { method: a.payout?.method ?? "", bank: a.payout?.bank ?? "", accountTitle: a.payout?.accountTitle ?? "", account: "" },
        }
      : null;
  const dirty = Boolean(form && JSON.stringify(form) !== JSON.stringify(initial()));

  function patch(next: Partial<FormState>, clear: string) {
    setForm((f) => (f ? { ...f, ...next } : f));
    setErrors((e) => ({ ...e, [clear]: undefined }));
  }
  function patchPayout(next: Partial<FormState["payout"]>, clear: string) {
    setForm((f) => (f ? { ...f, payout: { ...f.payout, ...next } } : f));
    setErrors((e) => ({ ...e, [clear]: undefined }));
  }

  async function save() {
    if (!form) return;
    setSaving(true);
    try {
      const body: UpdateMeInput = {
        name: form.name.trim(),
        phone: form.phone.trim(),
        city: form.city.trim(),
        website: form.website.trim(),
        payout: form.payout.method
          ? { method: form.payout.method, bank: form.payout.bank.trim(), accountTitle: form.payout.accountTitle.trim(), account: form.payout.account.trim() }
          : { method: "" },
      };
      await updateMe(body);
      toast.success("Profile updated.", { description: "Your changes have been saved." });
      setForm(null);
      setErrors({});
    } catch (error) {
      const fields = apiFieldErrors(error);
      if (Object.keys(fields).length) {
        setErrors(fields);
        const first = Object.keys(fields)[0]!;
        focusById(first.startsWith("payout.") ? `profile-pay-${first.slice(7)}` : `profile-${first}`);
      } else toast.error(apiErrorMessage(error, "Couldn't save your profile. Try again."));
    } finally {
      setSaving(false);
    }
  }

  const actions = editing ? (
    <div className="flex gap-2">
      <Button variant="outline" className="h-9" disabled={saving} onClick={() => (dirty ? setConfirmDiscard(true) : setForm(null))}>
        <X className="size-4" />
        Cancel
      </Button>
      <Button className="h-9" disabled={saving || !dirty} onClick={() => void save()}>
        {saving ? <Loader2 className="size-4 animate-spin" /> : <BadgeCheck className="size-4" />}
        Save Changes
      </Button>
    </div>
  ) : (
    <Button className="h-9" disabled={!a} onClick={() => { setForm(initial()); setErrors({}); }}>
      <Pencil className="size-4" />
      Edit Profile
    </Button>
  );

  const status = a ? AFFILIATE_STATUS[a.status] : null;

  return (
    <PageContainer>
      <PageHeader title="Profile" description="Manage your personal, affiliate and payment details." actions={actions} />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState title="We couldn't load your profile" description="Check your connection and try again." onRetry={q.refetch} />
        </div>
      ) : !a || !me ? (
        <div className="space-y-5" aria-busy="true" aria-label="Loading your profile">
          <Skeleton className="h-40 rounded-xl" />
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Skeleton className="h-72 rounded-xl" />
            <Skeleton className="h-72 rounded-xl" />
          </div>
          <Skeleton className="h-56 rounded-xl" />
        </div>
      ) : (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          className="space-y-5"
        >
          <section aria-label="Profile overview" className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
            <div className="h-20 border-b border-border bg-primary-soft/70" />
            <div className="flex flex-col gap-4 px-5 pb-5 sm:flex-row sm:items-end">
              <div className="-mt-12 rounded-2xl bg-card p-1">
                <span role="img" aria-label={a.name} className="grid size-24 shrink-0 place-items-center rounded-2xl bg-primary-soft text-3xl font-semibold text-primary">
                  {initials(a.name)}
                </span>
              </div>
              <div className="min-w-0 flex-1 sm:pb-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-xl font-semibold">{a.name}</h2>
                  {status ? (
                    <span title="Account status">
                      <span className="sr-only">Status: </span>
                      <ToneBadge tone={status.tone} label={status.label} />
                    </span>
                  ) : null}
                  {a.tier ? <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary">{a.tier}</span> : null}
                </div>
                <dl className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
                  <div className="flex items-center gap-1.5">
                    <dt>Affiliate ID</dt>
                    <dd className="font-mono font-medium text-foreground">{a.id}</dd>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <dt className="inline-flex items-center gap-1">
                      <CalendarDays className="size-3.5" />
                      Registered
                    </dt>
                    <dd className="font-medium text-foreground">{shortDate(a.joinedAt)}</dd>
                  </div>
                </dl>
              </div>
              <Button type="button" variant="outline" size="sm" className="h-9 self-start sm:self-end" onClick={() => copyCode(a.code)} aria-label={`Copy referral code ${a.code}`}>
                <span className="text-muted-foreground">Code</span>
                <span className="font-mono font-semibold">{a.code}</span>
                <Copy className="size-3.5" />
              </Button>
            </div>
            {a.status !== "active" && a.statusReason ? (
              <p className="mx-5 mb-4 rounded-lg bg-destructive-soft px-3 py-2 text-xs text-destructive">{a.statusReason}</p>
            ) : null}
          </section>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Card id="personal-title" title="Personal Information" description={editing ? "Update your contact details." : "How TST contacts you."} icon={<BadgeCheck className="size-4" />}>
              {form ? (
                <div className="space-y-4">
                  <FormField id="profile-name" label="Name" required error={errors["name"]}>
                    <Input {...inputA11y("profile-name", errors["name"])} value={form.name} maxLength={120} autoComplete="name" onChange={(e) => patch({ name: e.target.value }, "name")} />
                  </FormField>
                  <FormField
                    id="profile-email"
                    label="Email"
                    error={undefined}
                    hint={
                      <span className="inline-flex items-center gap-1">
                        <Lock className="size-3" />
                        You sign in with this email — contact TST support to change it.
                      </span>
                    }
                  >
                    <Input id="profile-email" value={a.email} readOnly disabled className="h-10" />
                  </FormField>
                  <FormField id="profile-phone" label="Phone" required error={errors["phone"]}>
                    <Input {...inputA11y("profile-phone", errors["phone"])} value={form.phone} inputMode="tel" autoComplete="tel" maxLength={20} onChange={(e) => patch({ phone: e.target.value }, "phone")} />
                  </FormField>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <FormField id="profile-city" label="City" error={errors["city"]}>
                      <Input {...inputA11y("profile-city", errors["city"])} value={form.city} maxLength={80} autoComplete="address-level2" onChange={(e) => patch({ city: e.target.value }, "city")} />
                    </FormField>
                    <FormField id="profile-website" label="Website or profile" error={errors["website"]}>
                      <Input {...inputA11y("profile-website", errors["website"])} value={form.website} maxLength={255} placeholder="instagram.com/yourname" onChange={(e) => patch({ website: e.target.value }, "website")} />
                    </FormField>
                  </div>
                </div>
              ) : (
                <dl className="divide-y divide-border">
                  <Row label="Name">{a.name}</Row>
                  <Row label="Email">{a.email}</Row>
                  <Row label="Phone">{a.phone ?? "—"}</Row>
                  <Row label="City">{a.city ?? "—"}</Row>
                  <Row label="Website">{a.website ?? "—"}</Row>
                </dl>
              )}
            </Card>

            <Card id="affiliate-title" title="Affiliate Information" description="Set by TST — contact support if anything here looks wrong." icon={<ShieldCheck className="size-4" />}>
              <dl className="divide-y divide-border">
                <Row label="Affiliate ID">
                  <span className="font-mono">{a.id}</span>
                </Row>
                <Row label="Referral Code">
                  <button
                    type="button"
                    onClick={() => copyCode(a.code)}
                    className="inline-flex items-center gap-1.5 rounded-sm font-mono outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={`Copy referral code ${a.code}`}
                  >
                    {a.code}
                    <Copy className="size-3.5 text-muted-foreground" />
                  </button>
                </Row>
                <Row label="Status">{status ? <ToneBadge tone={status.tone} label={status.label} /> : null}</Row>
                <Row label="Registered">{shortDate(a.joinedAt)}</Row>
                <Row label="Approved">{a.approvedAt ? shortDate(a.approvedAt) : "Not yet"}</Row>
                <Row label="Commission">
                  <span className="font-normal text-muted-foreground">
                    {a.commissionRate !== null ? `Your rate ${a.commissionRate}% · ` : "Course rates · "}
                    {formatCurrency(me?.commission.earned ?? 0)} earned
                  </span>
                </Row>
                <Row label="Registered learners">
                  {formatNumber(me.lifetime.signups)}
                  <span className="ml-1 font-normal text-muted-foreground">since joining</span>
                </Row>
                <Row label="Conversions">
                  {formatNumber(me.lifetime.conversions)}
                  <span className="ml-1 font-normal text-muted-foreground">({me.lifetime.conversionRate.toFixed(1)}% converted)</span>
                </Row>
              </dl>
              <Link to="/affiliate/referrals" className="mt-2 inline-flex rounded-sm text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                View your referrals →
              </Link>
            </Card>
          </div>

          <Card id="payment-title" title="Payment Information" description="Where TST sends your payouts once commissions are calculated." icon={<Building2 className="size-4" />}>
            {form ? (
              <div className="space-y-4">
                <fieldset>
                  <legend className="mb-1.5 text-xs font-medium">Payment Method</legend>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {METHODS.map((m) => {
                      const active = form.payout.method === m.key;
                      return (
                        <label
                          key={m.key}
                          className={cn(
                            "flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                            active ? "border-primary/40 bg-primary-soft/60" : "border-border hover:bg-surface",
                          )}
                        >
                          <input
                            type="radio"
                            name="profile-payment-method"
                            className="sr-only"
                            checked={active}
                            onChange={() => patchPayout({ method: m.key, account: "" }, "payout.method")}
                          />
                          <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg", active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
                            <m.icon className="size-4" />
                          </span>
                          <span className="min-w-0">
                            <span className="block font-medium">{m.label}</span>
                            <span className="block truncate font-mono text-[11px] text-muted-foreground">
                              {a.payout?.method === m.key ? a.payout.account : "Not set up"}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  {errors["payout.method"] ? <p className="mt-1 text-xs text-destructive">{errors["payout.method"]}</p> : null}
                </fieldset>
                {form.payout.method ? (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <FormField id="profile-pay-accountTitle" label="Account Holder" required error={errors["payout.accountTitle"]} hint="Must match your partner name, or payouts are rejected.">
                      <Input {...inputA11y("profile-pay-accountTitle", errors["payout.accountTitle"])} value={form.payout.accountTitle} maxLength={120} onChange={(e) => patchPayout({ accountTitle: e.target.value }, "payout.accountTitle")} />
                    </FormField>
                    {form.payout.method === "bank_transfer" ? (
                      <FormField id="profile-pay-bank" label="Bank" required error={errors["payout.bank"]}>
                        <Input {...inputA11y("profile-pay-bank", errors["payout.bank"])} value={form.payout.bank} maxLength={80} placeholder="e.g. Meezan Bank" onChange={(e) => patchPayout({ bank: e.target.value }, "payout.bank")} />
                      </FormField>
                    ) : null}
                    <FormField
                      id="profile-pay-account"
                      label={form.payout.method === "bank_transfer" ? "IBAN or account number" : "Wallet number"}
                      required={a.payout?.method !== form.payout.method}
                      error={errors["payout.account"]}
                      hint={
                        a.payout?.method === form.payout.method && a.payout.account ? (
                          <span className="inline-flex items-center gap-1">
                            <Lock className="size-3" />
                            Saved as <span className="font-mono">{a.payout.account}</span> — leave blank to keep it.
                          </span>
                        ) : null
                      }
                    >
                      <Input
                        {...inputA11y("profile-pay-account", errors["payout.account"])}
                        value={form.payout.account}
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={34}
                        placeholder={form.payout.method === "bank_transfer" ? "PK36SCBL0000001123456702" : "03001234567"}
                        className={cn(inputA11y("profile-pay-account", errors["payout.account"]).className, "font-mono")}
                        onChange={(e) => patchPayout({ account: e.target.value }, "payout.account")}
                      />
                    </FormField>
                  </div>
                ) : null}
              </div>
            ) : (
              <>
                <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="rounded-lg border border-border px-4 py-3">
                    <dt className="text-xs text-muted-foreground">Payment Method</dt>
                    <dd className="mt-1 text-sm font-medium">{a.payout?.methodLabel ?? "Not set up"}</dd>
                  </div>
                  <div className="rounded-lg border border-border px-4 py-3">
                    <dt className="text-xs text-muted-foreground">Account Holder</dt>
                    <dd className="mt-1 text-sm font-medium">{a.payout?.accountTitle ?? "—"}</dd>
                  </div>
                  <div className="rounded-lg border border-border px-4 py-3">
                    <dt className="text-xs text-muted-foreground">Account Details</dt>
                    <dd className="mt-1 font-mono text-sm font-medium">{a.payout?.account ?? "—"}</dd>
                    {a.payout?.bank ? <dd className="text-[11px] text-muted-foreground">{a.payout.bank}</dd> : null}
                  </div>
                </dl>
                <p className="mt-3 flex items-center gap-1.5 rounded-lg bg-surface/60 px-3 py-2 text-xs text-muted-foreground">
                  <ShieldCheck className="size-3.5 shrink-0 text-success" />
                  Account numbers are masked for your security and are never shown in full.
                </p>
              </>
            )}
          </Card>

          {editing ? (
            <div className="flex justify-end gap-2 border-t border-border pt-4">
              <Button type="button" variant="outline" disabled={saving} onClick={() => (dirty ? setConfirmDiscard(true) : setForm(null))}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving || !dirty}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                Save Changes
              </Button>
            </div>
          ) : null}
        </form>
      )}

      <ConfirmDialog
        open={confirmDiscard}
        onOpenChange={setConfirmDiscard}
        title="Discard your changes?"
        description="The changes you've made to your profile won't be saved."
        confirmLabel="Discard changes"
        destructive
        onConfirm={async () => {
          setForm(null);
          setErrors({});
        }}
      />
    </PageContainer>
  );
}
