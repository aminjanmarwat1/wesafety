import { useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  Camera,
  ChartLine,
  Loader2,
  Mail,
  Pencil,
  Percent,
  ReceiptText,
  Target,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useSalesMutations, useSalesProfile } from "@/hooks/useSalesAgentPortal";
import { formatCurrency, formatNumber } from "@/lib/format";
import { getSalesAgentSession } from "@/lib/salesAgentAuth";
import { cn } from "@/lib/utils";
import { SalesFieldError, type SalesAgentProfile } from "@/api/sales";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { FormField } from "../../admin/common/FormBits";
import { inputA11y } from "../../admin/common/formUtils";
import { AgentAvatar } from "./AgentAvatar";
import { ProfileSecurity } from "./ProfileSecurity";

const MAX_PHOTO = 2 * 1024 * 1024;

function Card({
  id,
  title,
  description,
  action,
  children,
}: {
  id: string;
  title: string;
  description: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div>
          <h2 id={id} className="text-sm font-semibold">
            {title}
          </h2>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
        {action}
      </div>
      <div className="px-5 py-2">{children}</div>
    </section>
  );
}

function Row({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="flex flex-col gap-0.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <dt className="text-sm text-muted-foreground">
        {label}
        {hint ? <span className="block text-[11px] text-subtle-foreground">{hint}</span> : null}
      </dt>
      <dd className="min-w-0 text-sm font-medium sm:text-right">{children}</dd>
    </div>
  );
}

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" });

function ProfileCard({ p, email }: { p: SalesAgentProfile; email: string }) {
  const a = p.agent;
  const { updateProfile } = useSalesMutations();
  const fileRef = useRef<HTMLInputElement>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [phone, setPhone] = useState(a.phone);
  const [phoneError, setPhoneError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);

  async function savePhoto(photo: string | null) {
    setPhotoBusy(true);
    try {
      await updateProfile({ photo });
      toast.success(photo ? "Photo updated." : "Photo removed.");
    } catch (error) {
      toast.error(error instanceof SalesFieldError ? error.message : "Couldn't update your photo.");
    } finally {
      setPhotoBusy(false);
    }
  }

  function pickPhoto(file: File | undefined) {
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) {
      toast.error("Use a PNG, JPG or WebP image.");
      return;
    }
    if (file.size > MAX_PHOTO) {
      toast.error("That image is too large — keep it under 2 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => void savePhoto(String(reader.result));
    reader.readAsDataURL(file);
  }

  async function savePhone() {
    setSaving(true);
    try {
      await updateProfile({ phone });
      toast.success("Phone number updated.");
      setEditing(false);
    } catch (error) {
      if (error instanceof SalesFieldError) setPhoneError(error.message);
      else toast.error("Couldn't save your phone number.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-labelledby="profile-title"
      className="min-w-0 rounded-xl border border-border bg-card"
    >
      <div className="flex flex-col gap-5 border-b border-border px-5 py-5 sm:flex-row sm:items-center">
        <div className="relative w-fit">
          <AgentAvatar name={a.name} className="size-20 text-xl" />
          {photoBusy ? (
            <span className="absolute inset-0 grid place-items-center rounded-full bg-card/70">
              <Loader2 className="size-5 animate-spin text-primary" />
            </span>
          ) : null}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="profile-title" className="text-lg font-semibold">
              {a.name}
            </h2>
            <ToneBadge
              tone={a.status === "active" ? "success" : "danger"}
              label={a.status === "active" ? "Active" : "Suspended"}
            />
          </div>
          <p className="text-sm text-muted-foreground">
            Sales Agent · <span className="font-mono text-xs">{a.agentId}</span> · {a.region}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              aria-label="Upload a profile photo"
              onChange={(e) => {
                pickPhoto(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <Button
              size="sm"
              variant="outline"
              className="h-8"
              disabled={photoBusy}
              onClick={() => fileRef.current?.click()}
            >
              <Camera className="size-3.5" />
              {a.photo ? "Change photo" : "Upload photo"}
            </Button>
            {a.photo ? (
              <Button
                size="sm"
                variant="ghost"
                className="h-8 text-muted-foreground hover:text-destructive"
                disabled={photoBusy}
                onClick={() => void savePhoto(null)}
              >
                <Trash2 className="size-3.5" />
                Remove
              </Button>
            ) : null}
          </div>
          <p className="mt-1.5 text-[11px] text-muted-foreground">PNG, JPG or WebP, up to 2 MB.</p>
        </div>
      </div>
      <dl className="divide-y divide-border/70 px-5">
        <Row label="Name" hint="Managed by your manager">
          {a.name}
        </Row>
        <Row label="Agent ID">
          <span className="font-mono text-xs">{a.agentId}</span>
        </Row>
        <Row label="Email" hint="Used to sign in">
          <span className="inline-flex items-center gap-1.5 break-all">
            <Mail className="size-3.5 shrink-0 text-muted-foreground" />
            {email}
          </span>
        </Row>
        <Row label="Phone">
          {editing ? (
            <form
              noValidate
              className="flex flex-col gap-2 sm:items-end"
              onSubmit={(e) => {
                e.preventDefault();
                void savePhone();
              }}
            >
              <FormField
                id="profile-phone"
                label="Phone number"
                error={phoneError}
                className="w-full text-left sm:w-64"
              >
                <Input
                  {...inputA11y("profile-phone", phoneError)}
                  value={phone}
                  inputMode="tel"
                  maxLength={16}
                  autoFocus
                  onChange={(e) => {
                    setPhone(e.target.value);
                    setPhoneError(undefined);
                  }}
                />
              </FormField>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8"
                  disabled={saving}
                  onClick={() => {
                    setEditing(false);
                    setPhone(a.phone);
                    setPhoneError(undefined);
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" className="h-8" disabled={saving}>
                  {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
                  Save
                </Button>
              </div>
            </form>
          ) : (
            <span className="inline-flex items-center gap-2">
              <span className="tabular">{a.phone}</span>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 text-muted-foreground"
                aria-label="Edit phone number"
                onClick={() => setEditing(true)}
              >
                <Pencil className="size-3.5" />
              </Button>
            </span>
          )}
        </Row>
        <Row label="Department">{a.department}</Row>
        <Row label="Region">{a.region}</Row>
        <Row label="Manager">{a.manager}</Row>
        <Row label="Joined Date">{longDate(a.joinedAt)}</Row>
        <Row label="Status">
          <ToneBadge
            tone={a.status === "active" ? "success" : "danger"}
            label={a.status === "active" ? "Active" : "Suspended"}
          />
        </Row>
      </dl>
    </section>
  );
}

export function ProfilePage() {
  const q = useSalesProfile();
  const p = q.data;
  const email = getSalesAgentSession()?.email ?? "—";
  const hint = "vs previous 30 days";

  return (
    <PageContainer>
      <PageHeader title="Profile" description="Your details, sales record and account security." />
      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title="We couldn't load your profile"
            description="Check your connection and try again."
            onRetry={q.refetch}
          />
        </div>
      ) : !p ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-5" aria-busy="true">
          <Skeleton className="h-[560px] rounded-xl lg:col-span-3" />
          <Skeleton className="h-[560px] rounded-xl lg:col-span-2" />
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
            <div className="lg:col-span-3">
              <ProfileCard p={p} email={email} />
            </div>
            <div className="lg:col-span-2">
              <Card
                id="sales-info-title"
                title="Sales Information"
                description="Your terms and lifetime record with TST."
                action={
                  <Link
                    to="/sales-agent/commissions"
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    Commissions
                  </Link>
                }
              >
                <dl className="divide-y divide-border/70">
                  <Row label="Commission Rate" hint="Of every sale's final amount">
                    {p.sales.commissionRate}%
                  </Row>
                  <Row label="Monthly Target">
                    <span className="tabular">{formatCurrency(p.sales.monthlyTarget)}</span>
                  </Row>
                  <Row
                    label="Total Sales"
                    hint={`${formatNumber(p.sales.totalOrders)} orders · refunds excluded`}
                  >
                    <span className="tabular">{formatCurrency(p.sales.totalSales)}</span>
                  </Row>
                  <Row label="Total Customers">
                    <span className="tabular">{formatNumber(p.sales.totalCustomers)}</span>
                  </Row>
                  <Row label="Total Commission" hint="Pending, available and paid">
                    <span className="tabular text-success">
                      {formatCurrency(p.sales.totalCommission)}
                    </span>
                  </Row>
                </dl>
              </Card>
            </div>
          </div>

          <section
            aria-labelledby="performance-title"
            className="rounded-xl border border-border bg-card p-5"
          >
            <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 id="performance-title" className="text-sm font-semibold">
                  Performance Summary
                </h2>
                <p className="text-xs text-muted-foreground">{p.performance.label}</p>
              </div>
              <Link
                to="/sales-agent/performance"
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                <ChartLine className="size-3.5" />
                Full performance
              </Link>
            </div>
            <div className={cn("grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 xl:grid-cols-4")}>
              <AdminKpiCard
                label="Revenue"
                value={formatCurrency(p.performance.revenue.value)}
                change={p.performance.revenue.change ?? undefined}
                hint={hint}
                icon={<TrendingUp />}
              />
              <AdminKpiCard
                label="Orders"
                value={formatNumber(p.performance.orders.value)}
                change={p.performance.orders.change ?? undefined}
                hint={hint}
                icon={<ReceiptText />}
              />
              <AdminKpiCard
                label="Conversion Rate"
                value={`${p.performance.conversionRate.value.toFixed(1)}%`}
                change={p.performance.conversionRate.change ?? undefined}
                hint={`pts ${hint}`}
                icon={<Percent />}
              />
              <AdminKpiCard
                label="Target Achievement"
                value={`${p.performance.targetAchievement.value}%`}
                change={p.performance.targetAchievement.change ?? undefined}
                hint={`pts ${hint}`}
                icon={<Target />}
              />
            </div>
          </section>

          <ProfileSecurity
            passwordChangedAt={p.security.passwordChangedAt}
            sessions={p.security.sessions}
          />
        </div>
      )}
    </PageContainer>
  );
}
