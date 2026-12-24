import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Check, ReceiptText, UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { useSalesCommission } from "@/hooks/useSalesAgentPortal";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CommissionDetail } from "@/api/sales";
import { useSalesTerms } from "../useSalesPreferences";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { PAYMENT, longDate } from "../customers/customerMeta";
import { COMMISSION_STATUS } from "../dashboard/salesMeta";
import { orderDateTime } from "../orders/orderMeta";

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = `cm-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section
      aria-labelledby={id}
      className="border-t border-border pt-5 first:border-t-0 first:pt-0"
    >
      <h3
        id={id}
        className="mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground"
      >
        {title}
      </h3>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium">{children}</dd>
    </div>
  );
}

const STEPS = ["Sale", "Pending", "Validation", "Available", "Paid"];

/** How far along the five-step flow this commission is (or where it stopped). */
function Stepper({ d }: { d: CommissionDetail }) {
  const stage = d.row.stage;
  const reached = {
    refund_window: 1,
    validation: 2,
    available: 3,
    paid: 4,
    rejected: 2,
    reversed: 1,
  }[stage];
  const failed = stage === "rejected" || stage === "reversed";
  return (
    <ol className="mt-4 grid grid-cols-5 gap-1" aria-label="Commission progress">
      {STEPS.map((label, i) => {
        const done = i < reached || (!failed && i === reached && stage === "paid");
        const current = i === reached;
        const stop = failed && current;
        return (
          <li key={label} className="relative flex flex-col items-center text-center">
            {i > 0 ? (
              <span
                className={cn(
                  "absolute right-1/2 top-[11px] h-0.5 w-full -translate-y-1/2",
                  i <= reached ? "bg-primary" : "bg-border",
                )}
                aria-hidden="true"
              />
            ) : null}
            <span
              className={cn(
                "relative grid size-[22px] place-items-center rounded-full border-2",
                stop
                  ? "border-destructive bg-destructive text-white"
                  : done
                    ? "border-primary bg-primary text-primary-foreground"
                    : current
                      ? "border-primary bg-card text-primary"
                      : "border-border bg-card text-subtle-foreground",
              )}
            >
              {stop ? (
                <X className="size-3" strokeWidth={3} />
              ) : done ? (
                <Check className="size-3" strokeWidth={3} />
              ) : (
                <span className="size-1.5 rounded-full bg-current" />
              )}
            </span>
            <span
              className={cn(
                "mt-1.5 text-[10.5px] leading-tight",
                stop
                  ? "font-medium text-destructive"
                  : current || done
                    ? "font-medium"
                    : "text-muted-foreground",
              )}
            >
              {stop ? (stage === "rejected" ? "Rejected" : "Reversed") : label}
              {current && !stop ? <span className="sr-only"> (current)</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

const TONE_DOT = {
  default: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
} as const;

function Body({ d }: { d: CommissionDetail }) {
  const { pendingDays: PENDING_DAYS, refundWindowDays: REFUND_WINDOW_DAYS } = useSalesTerms();
  const r = d.row;
  const o = d.order;
  const st = COMMISSION_STATUS[r.status];
  const lost = r.status === "rejected" || r.status === "reversed";
  return (
    <>
      <div className="border-b border-border px-6 py-5 pr-12">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <SheetTitle className="font-mono text-base">{r.id}</SheetTitle>
            <SheetDescription>
              {r.customer} · {r.course}
            </SheetDescription>
          </div>
          <ToneBadge tone={st.tone} label={st.label} />
        </div>
        <p
          className={cn(
            "tabular mt-4 text-2xl font-semibold tracking-[-0.01em]",
            lost ? "text-muted-foreground line-through" : "text-success",
          )}
        >
          {formatCurrency(r.commission)}
        </p>
        <p className="text-xs text-muted-foreground">
          {r.rate}% of {formatCurrency(r.orderAmount)}
          {r.stage === "validation"
            ? " · being validated"
            : r.stage === "refund_window"
              ? " · in the refund window"
              : ""}
        </p>
        <Stepper d={d} />
        <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Commission actions">
          <Button asChild size="sm" variant="outline" className="h-8">
            <Link to="/sales-agent/orders" search={{ order: r.orderId, date: "all" }}>
              <ReceiptText className="size-3.5" />
              View Order
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline" className="h-8">
            <Link to="/sales-agent/customers/$id" params={{ id: r.customerId }}>
              <UserRound className="size-3.5" />
              View Customer
            </Link>
          </Button>
        </div>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
        <Section title="Order">
          <dl>
            <Row label="Order">
              <Link
                to="/sales-agent/orders"
                search={{ order: r.orderId, date: "all" }}
                className="font-mono text-xs text-primary hover:underline"
              >
                {r.orderId}
              </Link>
            </Row>
            <Row label="Sale date">{orderDateTime(r.date)}</Row>
            <Row label="Payment">
              <ToneBadge tone={PAYMENT[o.payment].tone} label={PAYMENT[o.payment].label} />
            </Row>
          </dl>
        </Section>
        <Section title="Customer">
          <dl>
            <Row label="Name">
              <Link
                to="/sales-agent/customers/$id"
                params={{ id: r.customerId }}
                className="text-primary hover:underline"
              >
                {d.customer.name}
              </Link>
            </Row>
            <Row label="Customer ID">
              <span className="font-mono text-xs">{r.customerId}</span>
            </Row>
            <Row label="Phone">
              <span className="tabular">{d.customer.phone}</span>
            </Row>
          </dl>
        </Section>
        <Section title="Commission">
          <dl>
            <Row label="Course">{r.course}</Row>
            <Row label="Amount">
              <span className="tabular">{formatCurrency(r.orderAmount)}</span>
            </Row>
            <Row label="Commission rate">{r.rate}%</Row>
            <Row label="Commission">
              <span
                className={cn(
                  "tabular",
                  lost ? "text-muted-foreground line-through" : "text-success",
                )}
              >
                {formatCurrency(r.commission)}
              </span>
            </Row>
            <Row label="Validation period">
              {longDate(r.date)} – {longDate(r.availableAt)}
              <span className="block text-xs font-normal text-muted-foreground">
                {PENDING_DAYS} days: {REFUND_WINDOW_DAYS}-day refund window +{" "}
                {PENDING_DAYS - REFUND_WINDOW_DAYS}-day check
              </span>
            </Row>
            <Row label="Available date">
              {lost ? (
                <span className="font-normal text-muted-foreground">—</span>
              ) : (
                longDate(r.availableAt)
              )}
            </Row>
            {!lost ? (
              <Row label="Payout">
                {r.paidAt ? (
                  <>
                    {longDate(r.paidAt)}
                    <span className="block text-xs font-normal text-muted-foreground">
                      {r.payoutId ?? "Direct bank payment"}
                    </span>
                  </>
                ) : r.status === "available" ? (
                  <Link to="/sales-agent/wallet" className="text-primary hover:underline">
                    In your wallet
                  </Link>
                ) : (
                  <span className="font-normal text-muted-foreground">
                    After it becomes available
                  </span>
                )}
              </Row>
            ) : null}
            <Row label="Status">
              <ToneBadge tone={st.tone} label={st.label} />
              {o.commissionNote && r.status === "rejected" ? (
                <span className="mt-1 block max-w-[240px] text-xs font-normal text-destructive">
                  {o.commissionNote}
                </span>
              ) : null}
              {r.status === "reversed" && o.refundReason ? (
                <span className="mt-1 block max-w-[240px] text-xs font-normal text-muted-foreground">
                  Order refunded · {o.refundReason}
                </span>
              ) : null}
            </Row>
          </dl>
        </Section>
        <Section title="Timeline">
          <ol className="relative space-y-4 before:absolute before:bottom-1.5 before:left-[5px] before:top-1.5 before:w-px before:bg-border">
            {d.timeline.map((t) => (
              <li key={t.id} className="relative flex gap-3">
                <span
                  className={cn(
                    "relative mt-1.5 size-[11px] shrink-0 rounded-full border-2 border-card",
                    t.upcoming ? "bg-muted ring-1 ring-border" : TONE_DOT[t.tone],
                  )}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className={cn("text-sm font-medium", t.upcoming && "text-muted-foreground")}>
                    {t.title}
                    {t.upcoming ? (
                      <span className="ml-1.5 text-[11px] font-normal">· expected</span>
                    ) : null}
                  </p>
                  {t.detail ? <p className="text-xs text-muted-foreground">{t.detail}</p> : null}
                  <p className="mt-0.5 text-[11px] text-subtle-foreground">{orderDateTime(t.at)}</p>
                </div>
              </li>
            ))}
          </ol>
        </Section>
      </div>
    </>
  );
}

export function CommissionDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useSalesCommission(id);
  return (
    <Sheet open={Boolean(id)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-card p-0 sm:max-w-lg">
        {q.error ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Commission</SheetTitle>
            <ErrorState onRetry={q.refetch} />
          </div>
        ) : q.loading ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading commission</SheetTitle>
            <Skeleton className="h-8 w-40" />
            <Skeleton className="h-10 w-48" />
            <Skeleton className="h-14" />
            <Skeleton className="h-72" />
          </div>
        ) : !q.data ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Commission not found</SheetTitle>
            <EmptyState
              title="Commission not found"
              description="Check the commission ID and try again."
            />
          </div>
        ) : (
          <Body d={q.data} />
        )}
      </SheetContent>
    </Sheet>
  );
}
