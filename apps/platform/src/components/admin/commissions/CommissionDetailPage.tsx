import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  BadgeCheck,
  CalendarClock,
  CircleDollarSign,
  Clock,
  CreditCard,
  Info,
  RotateCcw,
  Scale,
  SearchX,
  ShieldAlert,
  ShoppingBag,
  Undo2,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer } from "@/components/layout/PageContainer";
import { DataCard } from "@/components/common/StatCard";
import { EmptyState, ErrorState } from "@/components/common/states";
import { StatusBadge } from "@/components/common/StatusBadge";
import type { CommissionDetail, CommissionEvent } from "@/api/commissions";
import { useCommissionDetail } from "@/hooks/useCommissions";
import { formatCurrency } from "@/lib/format";
import { REFERRAL_STAGE } from "@/lib/referralMeta";
import { cn } from "@/lib/utils";
import { formatRelative } from "../activity/activityMeta";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { useBreadcrumbLabel } from "../breadcrumbContext";
import { StudentAvatar } from "../students/StudentBits";
import { formatDay } from "../students/studentMeta";
import { CommissionStatusBadge, RecipientLink, TypeBadge } from "./CommissionBits";
import { RULE_STATE_META, STATUS_META } from "./commissionMeta";
import { useCommissionActions } from "./useCommissionActions";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-right font-medium text-foreground">{children}</dd>
    </div>
  );
}

export const EVENT_ICONS: Record<CommissionEvent["kind"], { icon: ReactNode; tone: string }> = {
  order: { icon: <ShoppingBag className="size-4" />, tone: "bg-muted text-muted-foreground" },
  payment: { icon: <CreditCard className="size-4" />, tone: "bg-success-soft text-success" },
  created: { icon: <CircleDollarSign className="size-4" />, tone: "bg-primary-soft text-primary" },
  validation: {
    icon: <CalendarClock className="size-4" />,
    tone: "bg-warning-soft text-warning-foreground",
  },
  available: { icon: <Scale className="size-4" />, tone: "bg-info-soft text-info" },
  approved: { icon: <BadgeCheck className="size-4" />, tone: "bg-info-soft text-info" },
  paid: { icon: <BadgeCheck className="size-4" />, tone: "bg-success-soft text-success" },
  refund: { icon: <Undo2 className="size-4" />, tone: "bg-destructive-soft text-destructive" },
  cancelled: { icon: <XCircle className="size-4" />, tone: "bg-destructive-soft text-destructive" },
  reversed: { icon: <Undo2 className="size-4" />, tone: "bg-destructive-soft text-destructive" },
  restored: { icon: <RotateCcw className="size-4" />, tone: "bg-primary-soft text-primary" },
  admin: {
    icon: <ShieldAlert className="size-4" />,
    tone: "bg-warning-soft text-warning-foreground",
  },
};

/** Price → discount → basis → rate → commission → refunds → payable (all server figures). */
export function calculationLines(d: CommissionDetail) {
  const c = d.commission;
  const lines: { label: string; value: string; emphasis?: boolean; muted?: boolean }[] = [
    {
      label: `Item price${d.item.quantity > 1 ? ` (${d.item.quantity} × ${formatCurrency(d.item.unitPrice)})` : ""}`,
      value: formatCurrency(d.item.unitPrice * d.item.quantity),
    },
  ];
  if (d.item.discount > 0)
    lines.push({ label: "Discount", value: `− ${formatCurrency(d.item.discount)}`, muted: true });
  lines.push({
    label: "Eligible basis (amount charged, excl. tax)",
    value: formatCurrency(c.basis),
  });
  lines.push({
    label: `${c.ruleName ?? c.ruleSourceLabel}`,
    value:
      c.rateType === "percent"
        ? `× ${c.rateSummary}`
        : `${c.rateSummary}${d.item.quantity > 1 ? ` × ${d.item.quantity}` : ""}`,
    muted: true,
  });
  lines.push({ label: "Commission earned", value: formatCurrency(c.amount), emphasis: true });
  if (c.reversedAmount > 0)
    lines.push({
      label: `Reversed after refunds (${d.adjustments.length})`,
      value: `− ${formatCurrency(c.reversedAmount)}`,
      muted: true,
    });
  if (c.status === "cancelled" || (c.status === "reversed" && c.reversedAmount < c.amount))
    lines.push({
      label: `${STATUS_META[c.status].label}${c.reason ? ` — ${c.reason}` : ""}`,
      value: `− ${formatCurrency(c.amount - c.reversedAmount)}`,
      muted: true,
    });
  lines.push({ label: "Payable", value: formatCurrency(c.payable), emphasis: true });
  return lines;
}

function NotFound({ id }: { id: string }) {
  return (
    <div className="rounded-xl border border-border bg-card py-6 shadow-card">
      <EmptyState
        icon={<SearchX className="size-5" />}
        title="Commission not found"
        description={`There's no commission with ID ${id}.`}
        action={
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/commissions">Back to commissions</Link>
          </Button>
        }
      />
    </div>
  );
}

export function CommissionDetailPage({ id }: { id: string }) {
  const query = useCommissionDetail(id);
  useBreadcrumbLabel(id, query.data?.commission.id);
  const actions = useCommissionActions();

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
  if (query.notFound || (!query.loading && !query.error && !query.data)) {
    return (
      <PageContainer>
        <NotFound id={id} />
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
  const c = d.commission;
  const voided = c.status === "cancelled" || c.status === "reversed";
  const progress = d.validation.days ? (d.validation.elapsedDays / d.validation.days) * 100 : 100;
  const note =
    c.status === "pending"
      ? `In the ${d.validation.days}-day validation period — a refund before ${formatDay(d.validation.endsAt)} reduces or reverses it.`
      : c.status === "available"
        ? `Validated${c.approvedAt ? " (approved early)" : ""} — credited to the affiliate's wallet. Payouts are made from the wallet balance.`
        : c.status === "paid"
          ? "Paid out to the affiliate."
          : `${STATUS_META[c.status].label}${c.reason ? ` — ${c.reason}` : ""}.`;

  return (
    <PageContainer>
      <section className="mb-6 rounded-xl border border-border bg-card p-5 shadow-card sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-mono text-xl font-semibold tracking-tight sm:text-2xl">{c.id}</h1>
              <CommissionStatusBadge status={c.status} />
              <TypeBadge />
            </div>
            <p
              className={cn(
                "tabular mt-2 text-3xl font-semibold tracking-tight",
                voided && "text-muted-foreground line-through",
              )}
            >
              {formatCurrency(voided ? c.amount : c.payable)}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              for{" "}
              <RecipientLink
                id={c.affiliate.id}
                name={c.affiliate.name}
                className="font-medium text-foreground"
              />{" "}
              · {c.rateSummary} of {formatCurrency(c.basis)} · earned {formatDay(c.earnedAt)}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link to="/admin/commissions">
                <ArrowLeft className="size-4" />
                All commissions
              </Link>
            </Button>
            {d.actions?.approve ? (
              <Button variant="outline" size="sm" onClick={() => actions.run("approve", c)}>
                <BadgeCheck className="size-4" />
                Approve early
              </Button>
            ) : null}
            {d.actions?.restore ? (
              <Button variant="outline" size="sm" onClick={() => actions.run("restore", c)}>
                <RotateCcw className="size-4" />
                Restore
              </Button>
            ) : null}
            {d.actions?.reverse ? (
              <Button
                variant="outline"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={() => actions.run("reverse", c)}
              >
                <XCircle className="size-4" />
                {c.status === "pending" ? "Cancel" : "Reverse"}
              </Button>
            ) : null}
          </div>
        </div>
        <p
          className={cn(
            "mt-4 flex items-start gap-2 rounded-lg px-3 py-2.5 text-sm",
            voided ? "bg-destructive-soft text-destructive" : "bg-surface text-muted-foreground",
          )}
        >
          <Info className="mt-0.5 size-4 shrink-0" />
          {note}
          {d.reverseBlockedReason ? ` ${d.reverseBlockedReason}` : ""}
        </p>
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="min-w-0 space-y-4 xl:col-span-2">
          <DataCard
            title="Calculation"
            description="From the order item as it was charged — never the current course price"
          >
            <dl className="divide-y divide-border/70">
              {calculationLines(d).map((line) => (
                <div
                  key={line.label}
                  className="flex items-center justify-between gap-3 py-2 text-sm"
                >
                  <dt
                    className={cn(
                      line.muted ? "text-muted-foreground" : "text-foreground",
                      line.emphasis && "font-semibold",
                    )}
                  >
                    {line.label}
                  </dt>
                  <dd
                    className={cn(
                      "tabular text-right",
                      line.emphasis
                        ? "text-base font-semibold"
                        : line.muted
                          ? "text-muted-foreground"
                          : "font-medium",
                    )}
                  >
                    {line.value}
                  </dd>
                </div>
              ))}
            </dl>
            {d.adjustments.length ? (
              <div className="mt-3 border-t border-border pt-3">
                <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                  Reversals (audit trail)
                </p>
                <ul className="divide-y divide-border rounded-lg border border-border text-sm">
                  {d.adjustments.map((a, i) => (
                    <li key={i} className="flex items-center justify-between gap-3 px-3 py-2">
                      <span className="min-w-0">
                        <span className="block truncate">{a.reason}</span>
                        <span className="block text-xs text-muted-foreground">
                          {formatDay(a.at)} · {a.by ?? "System"} · reversed total{" "}
                          {formatCurrency(a.reversedTotal)}
                        </span>
                      </span>
                      <span className="tabular shrink-0 text-destructive">
                        − {formatCurrency(a.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </DataCard>

          <DataCard
            title="Commission rule"
            description="Snapshot taken when the order was paid"
            actions={
              <Button asChild size="sm" variant="ghost">
                <Link to="/admin/commissions/rules">All rules</Link>
              </Button>
            }
          >
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium">{c.ruleName ?? c.ruleSourceLabel}</p>
                  <p className="text-xs text-muted-foreground">
                    {c.ruleId ? <span className="font-mono">{c.ruleId} · </span> : null}
                    {c.ruleSourceLabel}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="tabular text-lg font-semibold">{c.rateSummary}</span>
                  {d.rule ? <ToneBadge {...RULE_STATE_META[d.rule.state]} /> : null}
                </div>
              </div>
              {d.rule ? (
                <dl className="grid grid-cols-1 gap-x-8 border-t border-border pt-2 sm:grid-cols-2">
                  <Row label="Scope">{d.rule.scope}</Row>
                  <Row label="Priority">{d.rule.priority}</Row>
                  <Row label="Rule today">{d.rule.summary}</Row>
                  <Row label="Used by">{d.rule.usage.count} commissions</Row>
                </dl>
              ) : null}
              {d.otherCandidates?.length ? (
                <div>
                  <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                    Also matched on that day, but lower priority
                  </p>
                  <ul className="divide-y divide-border rounded-lg border border-border">
                    {d.otherCandidates.map((r) => (
                      <li
                        key={`${r.source}-${r.id ?? r.name}`}
                        className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                      >
                        <span className="min-w-0">
                          <span className="block truncate">{r.name}</span>
                          <span className="block text-xs text-muted-foreground">
                            {r.sourceLabel}
                          </span>
                        </span>
                        <span className="tabular shrink-0 text-muted-foreground">{r.summary}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {d.todayRule &&
              (d.todayRule.source !== c.ruleSource ||
                d.todayRule.id !== c.ruleId ||
                d.todayRule.summary !== c.rateSummary) ? (
                <p className="flex items-start gap-2 rounded-lg bg-info-soft px-3 py-2 text-xs text-info">
                  <Info className="mt-0.5 size-3.5 shrink-0" />
                  The same sale today would use “{d.todayRule.name}” ({d.todayRule.summary}) and
                  earn {formatCurrency(d.todayRule.amount)}. This commission keeps the rule it was
                  earned under.
                </p>
              ) : null}
            </div>
          </DataCard>

          <DataCard title="Timeline" description="Oldest first">
            <ol>
              {d.timeline.map((event, index) => {
                const { icon, tone } = EVENT_ICONS[event.kind];
                return (
                  <li key={`${event.kind}-${index}`} className="relative flex gap-3 pb-5 last:pb-0">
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
                        event.upcoming && "opacity-60",
                      )}
                    >
                      {icon}
                    </span>
                    <div className="min-w-0 pt-1">
                      <p
                        className={cn(
                          "text-sm text-foreground",
                          event.upcoming && "text-muted-foreground",
                        )}
                      >
                        {event.text}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatDay(event.at)} ·{" "}
                        {event.upcoming ? "scheduled" : formatRelative(event.at)} · {event.actor}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </DataCard>
        </div>

        <div className="min-w-0 space-y-4">
          <DataCard title="Affiliate">
            <div className="flex items-start gap-3">
              <StudentAvatar id={c.affiliate.id} name={c.affiliate.name} />
              <div className="min-w-0">
                <RecipientLink
                  id={c.affiliate.id}
                  name={c.affiliate.name}
                  className="block font-medium"
                />
                <p className="truncate text-xs text-muted-foreground">{d.affiliateInfo?.email}</p>
              </div>
            </div>
            <dl className="mt-3 border-t border-border pt-2">
              <Row label="Code">
                <span className="font-mono">{c.affiliate.code}</span>
              </Row>
              <Row label="Status">
                <StatusBadge status={c.affiliate.status} />
              </Row>
              <Row label="Own rate today">
                {d.affiliateInfo?.currentRate != null
                  ? `${d.affiliateInfo.currentRate}%`
                  : "Course rates"}
              </Row>
            </dl>
          </DataCard>

          {c.referral ? (
            <DataCard title="Referral">
              <dl>
                <Row label="Referral">
                  <Link
                    to="/admin/referrals/$id"
                    params={{ id: c.referral.id }}
                    className="font-mono outline-none hover:text-primary hover:underline"
                  >
                    {c.referral.id}
                  </Link>
                </Row>
                <Row label="Stage">
                  {REFERRAL_STAGE[c.referral.status as keyof typeof REFERRAL_STAGE] ? (
                    <ToneBadge
                      {...REFERRAL_STAGE[c.referral.status as keyof typeof REFERRAL_STAGE]}
                    />
                  ) : (
                    c.referral.status
                  )}
                </Row>
                <Row label="Attributed">
                  {c.referral.attributedAt ? formatDay(c.referral.attributedAt) : "—"}
                </Row>
                {c.referral.link ? <Row label="Link">{c.referral.link.code}</Row> : null}
              </dl>
            </DataCard>
          ) : null}

          <DataCard
            title="Validation period"
            description={`${d.validation.days} days after payment, in case of a refund`}
          >
            <div
              role="progressbar"
              aria-label="Validation period progress"
              aria-valuenow={d.validation.elapsedDays}
              aria-valuemin={0}
              aria-valuemax={d.validation.days}
              className="h-2 overflow-hidden rounded-full bg-muted"
            >
              <div
                className={cn(
                  "h-full rounded-full",
                  d.validation.state === "stopped"
                    ? "bg-muted-foreground/50"
                    : d.validation.state === "complete"
                      ? "bg-success"
                      : "bg-warning",
                )}
                style={{ width: `${d.validation.state === "complete" ? 100 : progress}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {d.validation.state === "complete"
                ? `Complete${c.approvedAt ? " — approved early" : ""}.`
                : d.validation.state === "stopped"
                  ? "Stopped — the commission won't be paid."
                  : `Day ${d.validation.elapsedDays} of ${d.validation.days} · becomes available ${formatDay(d.validation.endsAt)}`}
            </p>
            <dl className="mt-3 border-t border-border pt-2">
              <Row label="Starts">{formatDay(d.validation.startsAt)}</Row>
              <Row label="Ends">{formatDay(d.validation.endsAt)}</Row>
              <Row label="Available">{c.availableAt ? formatDay(c.availableAt) : "—"}</Row>
              <Row label="Paid">{c.paidAt ? formatDay(c.paidAt) : "—"}</Row>
            </dl>
          </DataCard>

          <DataCard title="Order">
            <dl>
              <Row label="Order">
                <Link
                  to="/admin/orders/$id"
                  params={{ id: d.order.id }}
                  className="font-mono outline-none hover:text-primary hover:underline focus-visible:underline"
                >
                  {d.order.id}
                </Link>
              </Row>
              {c.customer ? (
                <Row label="Learner">
                  <Link
                    to="/admin/students/$id"
                    params={{ id: c.customer.id }}
                    className="outline-none hover:text-primary hover:underline focus-visible:underline"
                  >
                    {c.customer.name}
                  </Link>
                  <span className="block text-xs font-normal text-muted-foreground">
                    {c.customer.id}
                  </span>
                </Row>
              ) : null}
              <Row label="Status">
                <StatusBadge status={d.order.status} />
              </Row>
              <Row label="Payment">{d.order.paymentStatus.replace(/_/g, " ")}</Row>
              <Row label="Paid">{formatCurrency(d.order.amountPaid)}</Row>
              {d.order.amountRefunded ? (
                <Row label="Refunded">{formatCurrency(d.order.amountRefunded)}</Row>
              ) : null}
              <Row label="Paid on">{d.order.paidAt ? formatDay(d.order.paidAt) : "—"}</Row>
            </dl>
          </DataCard>

          {c.course ? (
            <DataCard title="Course">
              <Link
                to="/admin/courses/$id"
                params={{ id: String(c.course.id) }}
                className="font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
              >
                {c.course.title}
              </Link>
              <dl className="mt-2">
                <Row label="Code">
                  <span className="font-mono">{c.course.code}</span>
                </Row>
                <Row label="Category">{d.course?.category ?? "—"}</Row>
                <Row label="Price today">
                  {d.course?.currentPrice != null ? formatCurrency(d.course.currentPrice) : "—"}
                </Row>
              </dl>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Clock className="size-3.5" />
                Commission uses the price charged ({formatCurrency(d.item.unitPrice)}), not today's
                price.
              </p>
            </DataCard>
          ) : null}
        </div>
      </div>

      {actions.dialogs}
    </PageContainer>
  );
}
