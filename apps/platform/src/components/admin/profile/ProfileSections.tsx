import { useState, type ChangeEvent, type ReactNode } from "react";
import {
  Ban,
  Briefcase,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  FileText,
  Loader2,
  Lock,
  Mail,
  Megaphone,
  Pencil,
  ShieldCheck,
  ShoppingCart,
  UserRound,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { usePlatformSettings } from "@/hooks/useAccountSettings";
import { useProfileMutations } from "@/hooks/useAdminProfile";
import { cn } from "@/lib/utils";
import type { AdminProfile, ProfileActivity } from "@/services/adminProfileApi";
import { FieldError } from "@/services/adminStudentsApi";
import { FormField } from "../common/FormBits";
import { focusById, inputA11y } from "../common/formUtils";
import {
  DEPARTMENTS_NOTE,
  ROLE_CANNOT,
  ago,
  dateTime,
  longDate,
  roleCan,
  roleLimits,
} from "./profileMeta";

export function SectionCard({
  id,
  icon,
  title,
  description,
  action,
  children,
}: {
  id: string;
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-24 rounded-xl border border-border bg-card shadow-card"
    >
      <div className="flex items-start gap-3 border-b border-border px-5 py-4 sm:px-6">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={`${id}-title`} className="text-sm font-semibold">
            {title}
          </h2>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
        {action}
      </div>
      <div className="p-5 sm:p-6">{children}</div>
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-medium">
        {children || <span className="font-normal text-muted-foreground">Not set</span>}
      </dd>
    </div>
  );
}

function ManagedNote({ children }: { children: ReactNode }) {
  return (
    <p className="mt-4 flex items-start gap-2 text-xs text-muted-foreground">
      <Lock className="mt-px size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

// --- Profile information (managed by a Super Admin in Team) ------------------------------

export function ProfileInfoSection({ p }: { p: AdminProfile }) {
  return (
    <SectionCard
      id="profile"
      icon={<UserRound className="size-4" />}
      title="Profile information"
      description="How you appear to other staff across the panel."
    >
      <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
        <Field label="Name">{p.name}</Field>
        <Field label="Job title">{p.jobTitle}</Field>
      </dl>
      <ManagedNote>
        {p.isSuperAdmin
          ? "Your name and job title are part of the Super Admin account."
          : "Your name and job title are managed by a Super Admin in Team. Ask them if something needs to change."}
      </ManagedNote>
    </SectionCard>
  );
}

// --- Contact information ----------------------------------------------------------------

export function ContactSection({ p }: { p: AdminProfile }) {
  const { updateContact } = useProfileMutations();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ phone: p.phone, location: p.location });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);

  function start() {
    setForm({ phone: p.phone, location: p.location });
    setErrors({});
    setEditing(true);
  }

  async function save() {
    setBusy(true);
    try {
      await updateContact(form);
      setEditing(false);
      toast.success("Contact details updated.");
    } catch (error) {
      if (error instanceof FieldError) {
        setErrors({ [error.field]: error.message });
        focusById(`pf-${error.field}`);
      } else toast.error("Couldn't save your contact details.");
    } finally {
      setBusy(false);
    }
  }

  const set = (k: keyof typeof form) => (e: ChangeEvent<HTMLInputElement>) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setErrors((x) => ({ ...x, [k]: undefined }));
  };

  return (
    <SectionCard
      id="contact"
      icon={<Mail className="size-4" />}
      title="Contact information"
      description="How TST staff can reach you."
      action={
        editing ? undefined : (
          <Button variant="outline" size="sm" onClick={start} aria-label="Edit contact information">
            <Pencil className="size-3.5" />
            Edit
          </Button>
        )
      }
    >
      {editing ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField id="pf-phone" label="Phone" error={errors["phone"]}>
              <Input
                {...inputA11y("pf-phone", errors["phone"])}
                type="tel"
                value={form.phone}
                onChange={set("phone")}
                placeholder="+92 300 1234567"
              />
            </FormField>
            <FormField id="pf-location" label="City" error={errors["location"]}>
              <Input
                {...inputA11y("pf-location", errors["location"])}
                value={form.location}
                maxLength={80}
                onChange={set("location")}
              />
            </FormField>
          </div>
          <div className="mt-5 flex justify-end gap-2 border-t border-border pt-4">
            <Button variant="outline" size="sm" onClick={() => setEditing(false)} disabled={busy}>
              Cancel
            </Button>
            <Button size="sm" onClick={() => void save()} disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
              Save changes
            </Button>
          </div>
        </>
      ) : (
        <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
          <Field label="Email">{p.email}</Field>
          <Field label="Phone">{p.phone}</Field>
          <Field label="City">{p.location}</Field>
        </dl>
      )}
      <ManagedNote>
        Your sign-in email is managed by a Super Admin in Team — email changes can't be made from
        your profile.
      </ManagedNote>
    </SectionCard>
  );
}

// --- Role information ----------------------------------------------------------------------

export function RoleSection({ p }: { p: AdminProfile }) {
  const platform = usePlatformSettings();
  const can = roleCan(p.permissions);
  return (
    <SectionCard
      id="role"
      icon={<Briefcase className="size-4" />}
      title="Role information"
      description={DEPARTMENTS_NOTE}
    >
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
        <Field label="Role">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary">
            <ShieldCheck className="size-3.5" />
            {p.role}
          </span>
        </Field>
        <Field label="Department">{p.department}</Field>
        <Field label="Employee ID">
          {p.employeeId ? <span className="font-mono text-xs">{p.employeeId}</span> : ""}
        </Field>
        <Field label="Member since">{longDate(p.joinedAt)}</Field>
      </dl>
      {p.isSuperAdmin ? null : (
        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-lg border border-border p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Your role can
            </p>
            <ul className="mt-2 space-y-1.5 text-sm">
              {can.length ? (
                can.map((c) => (
                  <li key={c} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                    {c}
                  </li>
                ))
              ) : (
                <li className="text-muted-foreground">No module permissions yet.</li>
              )}
            </ul>
            <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Needs a Super Admin
            </p>
            <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
              {ROLE_CANNOT.map((c) => (
                <li key={c} className="flex items-start gap-2">
                  <Ban className="mt-0.5 size-4 shrink-0" />
                  {c}
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-lg border border-border p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Your limits
            </p>
            {platform.data ? (
              <dl className="mt-2 divide-y divide-border text-sm">
                {roleLimits(platform.data).map((l) => (
                  <div key={l.label} className="flex items-center justify-between gap-3 py-2">
                    <dt className="text-muted-foreground">{l.label}</dt>
                    <dd className="tabular text-right font-medium">{l.value}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <Skeleton className="mt-2 h-40" />
            )}
            <p className="mt-2 text-xs text-muted-foreground">
              Anything above these needs a Super Admin.
            </p>
          </div>
        </div>
      )}
    </SectionCard>
  );
}

// --- Activity ------------------------------------------------------------------------------

const KIND_ICON: Record<ProfileActivity["kind"], typeof Clock> = {
  account: UserRound,
  security: ShieldCheck,
  orders: ShoppingCart,
  financial: Coins,
  partners: Users,
  content: Megaphone,
};

export function ActivitySection({ p }: { p: AdminProfile }) {
  const [filter, setFilter] = useState<"all" | "work" | "account">("all");
  const [showAll, setShowAll] = useState(false);
  const items = p.activity.filter((a) =>
    filter === "all"
      ? true
      : filter === "account"
        ? a.kind === "account" || a.kind === "security"
        : a.kind !== "account" && a.kind !== "security",
  );
  const visible = showAll ? items : items.slice(0, 8);
  return (
    <SectionCard
      id="activity"
      icon={<FileText className="size-4" />}
      title="Activity"
      description="What you've done recently, from the audit trail."
      action={
        <div role="radiogroup" aria-label="Activity filter" className="hidden gap-1 sm:flex">
          {(["all", "work", "account"] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                "rounded-full border px-2.5 py-1 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
                filter === f
                  ? "border-primary/40 bg-primary-soft text-foreground"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {f === "all" ? "All" : f === "work" ? "Work" : "Account & security"}
            </button>
          ))}
        </div>
      }
    >
      {visible.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Nothing here yet.</p>
      ) : (
        <ol className="space-y-0">
          {visible.map((a, i) => {
            const Icon = KIND_ICON[a.kind];
            return (
              <li key={a.id} className="relative flex gap-3 pb-4 last:pb-0">
                {i < visible.length - 1 ? (
                  <span
                    aria-hidden="true"
                    className="absolute left-4 top-9 h-[calc(100%-2rem)] w-px bg-border"
                  />
                ) : null}
                <span
                  className={cn(
                    "relative grid size-8 shrink-0 place-items-center rounded-full",
                    a.kind === "security"
                      ? "bg-success-soft text-success"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  <Icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1 pt-1">
                  <p className="text-sm font-medium">{a.title}</p>
                  {a.detail ? <p className="text-sm text-muted-foreground">{a.detail}</p> : null}
                  <p className="text-xs text-muted-foreground">
                    <time dateTime={a.at} title={dateTime(a.at)}>
                      {ago(a.at)}
                    </time>
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {items.length > 8 ? (
        <Button variant="ghost" size="sm" className="mt-3" onClick={() => setShowAll((s) => !s)}>
          {showAll ? "Show less" : `Show all ${items.length}`}
        </Button>
      ) : null}
    </SectionCard>
  );
}
