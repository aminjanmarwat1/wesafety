import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { AlertCircle, CircleCheck, Info, RotateCcw, ShoppingCart } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import type { CommissionEvent } from "@/api/commissions";
import { useMyCommissionDetail } from "@/hooks/useCommissions";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { COMMISSION_STATUS, dateTime, shortDate } from "./commissionMeta";
import { CommissionStepper } from "./StatusFlow";

const TONE: Record<CommissionEvent["kind"], { icon: typeof Info; dot: string }> = {
  order: { icon: ShoppingCart, dot: "bg-muted text-muted-foreground" },
  payment: { icon: CircleCheck, dot: "bg-success-soft text-success" },
  created: { icon: Info, dot: "bg-info-soft text-info" },
  validation: { icon: Info, dot: "bg-warning-soft text-warning-foreground" },
  available: { icon: CircleCheck, dot: "bg-success-soft text-success" },
  approved: { icon: CircleCheck, dot: "bg-success-soft text-success" },
  paid: { icon: CircleCheck, dot: "bg-success-soft text-success" },
  refund: { icon: RotateCcw, dot: "bg-warning-soft text-warning-foreground" },
  cancelled: { icon: AlertCircle, dot: "bg-destructive-soft text-destructive" },
  reversed: { icon: RotateCcw, dot: "bg-destructive-soft text-destructive" },
  restored: { icon: CircleCheck, dot: "bg-info-soft text-info" },
  admin: { icon: Info, dot: "bg-muted text-muted-foreground" },
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium">{children}</dd>
    </div>
  );
}

/** One of the affiliate's own commissions (the API returns 404 for anyone else's). */
export function CommissionDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useMyCommissionDetail(id);
  const d = q.data;
  const c = d?.commission;
  return (
    <Sheet open={Boolean(id)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-background p-0 sm:max-w-md">
        {q.notFound ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Commission not found</SheetTitle>
            <EmptyState
              title="Commission not found"
              description="Check the commission ID and try again."
            />
          </div>
        ) : q.error ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Commission</SheetTitle>
            <ErrorState onRetry={q.refetch} />
          </div>
        ) : !d || !c ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading commission</SheetTitle>
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-8 w-32" />
            <Skeleton className="h-48" />
          </div>
        ) : (
          <>
            <div className="border-b border-border px-6 py-5 pr-12">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <SheetTitle className="font-mono text-base">{c.id}</SheetTitle>
                  <SheetDescription>
                    {c.customer?.name ?? "Learner"} · {c.course?.title ?? ""}
                  </SheetDescription>
                </div>
                <ToneBadge
                  tone={COMMISSION_STATUS[c.status].tone}
                  label={COMMISSION_STATUS[c.status].label}
                />
              </div>
              <p
                className={cn(
                  "tabular mt-3 text-2xl font-semibold",
                  c.status === "cancelled" || c.status === "reversed"
                    ? "text-muted-foreground line-through"
                    : "text-success",
                )}
              >
                {formatCurrency(
                  c.status === "cancelled" || c.status === "reversed" ? c.amount : c.payable,
                )}
              </p>
              <p className="text-xs text-muted-foreground">
                {c.reason ?? COMMISSION_STATUS[c.status].description}
              </p>
            </div>
            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              <section
                aria-labelledby="com-flow-title"
                className="rounded-xl border border-border bg-surface/40 p-4"
              >
                <h3
                  id="com-flow-title"
                  className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                >
                  Status
                </h3>
                <CommissionStepper c={c} />
              </section>
              <section aria-labelledby="com-details-title">
                <h3
                  id="com-details-title"
                  className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                >
                  Details
                </h3>
                <dl className="mt-1 divide-y divide-border">
                  <Row label="Order">
                    <span className="font-mono">{c.order.id}</span>
                  </Row>
                  <Row label="Course">{c.course?.title ?? "—"}</Row>
                  <Row label="Learner">
                    {c.referral ? (
                      <Link
                        to="/affiliate/referrals"
                        search={{ ref: c.referral.id }}
                        className="rounded-sm text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {c.customer?.name ?? "Learner"}
                      </Link>
                    ) : (
                      (c.customer?.name ?? "—")
                    )}
                    {c.referral?.link ? (
                      <span className="block text-[11px] font-normal text-muted-foreground">
                        via {c.referral.link.name}
                      </span>
                    ) : null}
                  </Row>
                  <Row label="Amount charged">{formatCurrency(c.basis)}</Row>
                  <Row label="Rate">
                    {c.rateSummary}
                    <span className="block text-[11px] font-normal text-muted-foreground">
                      {c.ruleSourceLabel}
                    </span>
                  </Row>
                  <Row label="Commission earned">{formatCurrency(c.amount)}</Row>
                  {c.reversedAmount > 0 ? (
                    <Row label="Taken back (refunds)">− {formatCurrency(c.reversedAmount)}</Row>
                  ) : null}
                  <Row label="Payable">{formatCurrency(c.payable)}</Row>
                  <Row label="Validation period">
                    {shortDate(d.validation.startsAt)} – {shortDate(d.validation.endsAt)} (
                    {d.validation.days} days)
                  </Row>
                  <Row label="Available date">
                    {c.availableAt
                      ? shortDate(c.availableAt)
                      : c.status === "pending"
                        ? shortDate(c.validationEndsAt)
                        : "—"}
                  </Row>
                  <Row label="Paid date">{c.paidAt ? shortDate(c.paidAt) : "—"}</Row>
                </dl>
              </section>
              <section aria-labelledby="com-timeline-title">
                <h3
                  id="com-timeline-title"
                  className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                >
                  Timeline
                </h3>
                <ol className="relative mt-3 space-y-4 before:absolute before:bottom-2 before:left-[13px] before:top-2 before:w-px before:bg-border">
                  {d.timeline.map((e, i) => {
                    const st = TONE[e.kind];
                    return (
                      <li key={i} className={cn("relative flex gap-3", e.upcoming && "opacity-60")}>
                        <span
                          className={cn(
                            "z-10 grid size-7 shrink-0 place-items-center rounded-full ring-4 ring-background",
                            st.dot,
                          )}
                        >
                          <st.icon className="size-3.5" />
                        </span>
                        <div className="min-w-0 pt-0.5">
                          <p className="text-sm font-medium">{e.text}</p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {e.upcoming ? "Scheduled · " : ""}
                            {dateTime(e.at)}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
