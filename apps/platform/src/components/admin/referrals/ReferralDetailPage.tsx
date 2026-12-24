import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  Clock,
  Coins,
  CreditCard,
  MousePointerClick,
  RotateCcw,
  SearchX,
  ShieldAlert,
  ShoppingBag,
  Undo2,
  UserPlus,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer } from "@/components/layout/PageContainer";
import { DataCard } from "@/components/common/StatCard";
import { EmptyState, ErrorState } from "@/components/common/states";
import type { ReferralDetail } from "@/api/referrals";
import { useReferralDetail } from "@/hooks/useAffiliates";
import { formatCurrency, formatNumber } from "@/lib/format";
import { REFERRAL_STAGE, visitorLabel } from "@/lib/referralMeta";
import { cn } from "@/lib/utils";
import { formatRelative } from "../activity/activityMeta";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { useBreadcrumbLabel } from "../breadcrumbContext";
import { formatDay } from "../students/studentMeta";
import { useReferralActions } from "./useReferralActions";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-right font-medium text-foreground">{children}</dd>
    </div>
  );
}

const EVENT_ICONS: Record<
  ReferralDetail["timeline"][number]["kind"],
  { icon: ReactNode; tone: string }
> = {
  click: { icon: <MousePointerClick className="size-4" />, tone: "bg-info-soft text-info" },
  signup: { icon: <UserPlus className="size-4" />, tone: "bg-primary-soft text-primary" },
  order: { icon: <ShoppingBag className="size-4" />, tone: "bg-muted text-muted-foreground" },
  payment: { icon: <CreditCard className="size-4" />, tone: "bg-success-soft text-success" },
  cancel: { icon: <Ban className="size-4" />, tone: "bg-muted text-muted-foreground" },
  refund: { icon: <Undo2 className="size-4" />, tone: "bg-destructive-soft text-destructive" },
  expiry: { icon: <Clock className="size-4" />, tone: "bg-muted text-muted-foreground" },
  admin: {
    icon: <ShieldAlert className="size-4" />,
    tone: "bg-warning-soft text-warning-foreground",
  },
};

const dateTime = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

function ReferralNotFound({ id }: { id: string }) {
  return (
    <div className="rounded-xl border border-border bg-card py-6 shadow-card">
      <EmptyState
        icon={<SearchX className="size-5" />}
        title="Referral not found"
        description={`There's no referral with ID ${id}.`}
        action={
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/referrals">Back to all referrals</Link>
          </Button>
        }
      />
    </div>
  );
}

/** One referral from MySQL: attribution, orders and timeline. Staff with referrals.edit can reject / restore. */
export function ReferralDetailPage({ id }: { id: string }) {
  const query = useReferralDetail(id);
  useBreadcrumbLabel(id, query.data?.referral.id);
  const actions = useReferralActions();

  if (query.loading) {
    return (
      <PageContainer>
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-36 rounded-xl" />
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Skeleton className="h-96 rounded-xl xl:col-span-2" />
            <Skeleton className="h-96 rounded-xl" />
          </div>
        </div>
      </PageContainer>
    );
  }
  if (query.notFound || (!query.error && !query.data)) {
    return (
      <PageContainer>
        <ReferralNotFound id={id} />
      </PageContainer>
    );
  }
  if (query.error || !query.data) {
    return (
      <PageContainer>
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <ErrorState onRetry={query.refetch} />
        </div>
      </PageContainer>
    );
  }

  const d = query.data;
  const r = d.referral;
  const s = REFERRAL_STAGE[r.status];

  return (
    <PageContainer>
      <section className="mb-6 rounded-xl border border-border bg-card p-5 shadow-card sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-mono text-xl font-semibold tracking-tight sm:text-2xl">{r.id}</h1>
              <ToneBadge tone={s.tone} label={s.label} />
              <span className="inline-flex rounded bg-violet-100 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-violet-700 dark:bg-violet-950 dark:text-violet-300">
                Affiliate
              </span>
            </div>
            <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <Link
                to="/admin/affiliates/$id"
                params={{ id: r.affiliate.id }}
                className="font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
              >
                {r.affiliate.name}
              </Link>
              <ArrowRight className="size-4 text-muted-foreground" aria-label="referred" />
              {r.customer ? (
                <Link
                  to="/admin/students/$id"
                  params={{ id: r.customer.id }}
                  className="font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
                >
                  {r.customer.name}
                </Link>
              ) : (
                <span className="text-muted-foreground">{visitorLabel}</span>
              )}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{r.reason ?? s.description}</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link to="/admin/referrals">
                <ArrowLeft className="size-4" />
                All referrals
              </Link>
            </Button>
            {d.actions.restore ? (
              <Button size="sm" variant="outline" onClick={() => actions.run("restore", r)}>
                <RotateCcw className="size-4" />
                Restore
              </Button>
            ) : null}
            {d.actions.reject ? (
              <Button
                size="sm"
                variant="outline"
                className="text-destructive hover:text-destructive"
                onClick={() => actions.run("reject", r)}
              >
                <XCircle className="size-4" />
                Reject
              </Button>
            ) : null}
          </div>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-border pt-4 sm:grid-cols-4">
          <div>
            <dt className="text-xs text-muted-foreground">Clicks</dt>
            <dd className="tabular text-lg font-semibold">{formatNumber(d.attribution.clicks)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Orders</dt>
            <dd className="tabular text-lg font-semibold">{formatNumber(d.orders.length)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Revenue</dt>
            <dd className="tabular text-lg font-semibold">
              {formatCurrency(r.revenue, { compact: true })}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Commission</dt>
            <dd className="text-sm font-medium">
              {r.commission ? (
                formatCurrency(r.commission)
              ) : (
                <span className="text-muted-foreground">None</span>
              )}
            </dd>
          </div>
        </dl>
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="min-w-0 space-y-4 xl:col-span-2">
          <DataCard
            title="Attributed orders"
            description="Only paid (confirmed or completed) orders count as conversions"
            padded={false}
          >
            {d.orders.length === 0 ? (
              <EmptyState
                icon={<ShoppingBag className="size-5" />}
                title="No orders yet"
                description="Orders the learner places inside the attribution window appear here."
              />
            ) : (
              <ul className="divide-y divide-border">
                {d.orders.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                    <span className="min-w-0 flex-1">
                      <Link
                        to="/admin/orders/$id"
                        params={{ id: o.id }}
                        className="font-mono text-xs font-semibold outline-none hover:text-primary hover:underline focus-visible:underline"
                      >
                        {o.id}
                      </Link>
                      <span className="block truncate text-xs text-muted-foreground">
                        {o.courseTitle ?? "—"} · placed {formatDay(o.placedAt)}
                        {o.paidAt ? ` · paid ${formatDay(o.paidAt)}` : ""}
                      </span>
                    </span>
                    <span className="tabular text-right text-sm">
                      <span className="block font-semibold">{formatCurrency(o.total)}</span>
                      <span className="block text-[11px] text-muted-foreground">
                        {formatCurrency(o.netPaid)} net paid
                      </span>
                    </span>
                    <ToneBadge
                      tone={
                        o.countsAsConversion
                          ? "success"
                          : o.status === "pending"
                            ? "warning"
                            : "neutral"
                      }
                      label={
                        o.countsAsConversion
                          ? "Counts"
                          : o.status === "pending"
                            ? "Awaiting payment"
                            : `${o.status} · doesn't count`
                      }
                    />
                  </li>
                ))}
              </ul>
            )}
          </DataCard>

          <DataCard title="Timeline" description="From the first click to today">
            {d.timeline.length === 0 ? (
              <EmptyState title="No events" />
            ) : (
              <ol>
                {d.timeline.map((e, index) => {
                  const { icon, tone } = EVENT_ICONS[e.kind];
                  return (
                    <li key={`${e.kind}-${index}`} className="relative flex gap-3 pb-5 last:pb-0">
                      {index < d.timeline.length - 1 ? (
                        <span
                          className="absolute bottom-0 left-4 top-9 w-px bg-border"
                          aria-hidden="true"
                        />
                      ) : null}
                      <span
                        className={cn(
                          "relative z-10 grid size-8 shrink-0 place-items-center rounded-full",
                          tone,
                        )}
                      >
                        {icon}
                      </span>
                      <div className="min-w-0 pt-1">
                        <p className="text-sm text-foreground">{e.text}</p>
                        <p className="text-xs text-muted-foreground">
                          {dateTime(e.at)} · {formatRelative(e.at)}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </DataCard>
        </div>

        <div className="min-w-0 space-y-4">
          <DataCard title="Attribution">
            <dl>
              <Row label="Model">{d.attribution.model}</Row>
              <Row label="Window">{d.attribution.windowDays} days</Row>
              <Row label="How">{r.sourceLabel}</Row>
              <Row label="Referral link">
                {r.link ? (
                  <span>
                    {r.link.name}
                    <span className="block font-mono text-[11px] font-normal text-muted-foreground">
                      {r.link.code}
                    </span>
                  </span>
                ) : (
                  "—"
                )}
              </Row>
              <Row label="Landing page">
                <span className="font-mono text-xs">{d.attribution.landingPage ?? "—"}</span>
              </Row>
              <Row label="First click">{dateTime(d.attribution.firstClickAt ?? r.clickedAt)}</Row>
              <Row label="Last click">{dateTime(d.attribution.lastClickAt)}</Row>
              <Row label="Registered">{dateTime(r.registeredAt)}</Row>
              <Row label="Converted">{dateTime(r.convertedAt)}</Row>
              <Row label={r.status === "expired" ? "Expired" : "Window ends"}>
                {dateTime(r.expiresAt)}
              </Row>
            </dl>
          </DataCard>

          <DataCard title="Affiliate">
            <dl>
              <Row label="Name">
                <Link
                  to="/admin/affiliates/$id"
                  params={{ id: r.affiliate.id }}
                  className="outline-none hover:text-primary hover:underline focus-visible:underline"
                >
                  {r.affiliate.name}
                </Link>
              </Row>
              <Row label="ID">
                <span className="font-mono">{r.affiliate.id}</span>
              </Row>
              <Row label="Code">
                <span className="font-mono">{r.affiliate.code}</span>
              </Row>
            </dl>
          </DataCard>

          {r.customer ? (
            <DataCard title="Learner">
              <dl>
                <Row label="Name">
                  <Link
                    to="/admin/students/$id"
                    params={{ id: r.customer.id }}
                    className="outline-none hover:text-primary hover:underline focus-visible:underline"
                  >
                    {r.customer.name}
                  </Link>
                </Row>
                <Row label="Learner no.">
                  <span className="font-mono">{r.customer.id}</span>
                </Row>
                {r.customer.email ? <Row label="Email">{r.customer.email}</Row> : null}
              </dl>
            </DataCard>
          ) : null}

          <p className="flex items-start gap-2 px-1 text-xs text-muted-foreground">
            <Coins className="mt-0.5 size-3.5 shrink-0" />
            {r.commission > 0
              ? `${formatCurrency(r.commission)} commission earned through this referral — see Referral rewards and Commissions.`
              : "Commission is recorded by the Commissions module when an attributed order is paid."}
          </p>
        </div>
      </div>

      {actions.dialogs}
    </PageContainer>
  );
}
