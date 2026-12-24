import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { BookOpen, Coins, Loader2, UserRound, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { useCan } from "@/hooks/useCan";
import { useSalesMutations, useSalesOrder } from "@/hooks/useSalesAgentPortal";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { OrderDetail } from "@/api/sales";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { ENROLLMENT_STATUS, PAYMENT, longDate } from "../customers/customerMeta";
import { COMMISSION_STATUS } from "../dashboard/salesMeta";
import { METHOD_LABEL, orderDateTime } from "./orderMeta";

function Section({
  id,
  title,
  action,
  children,
  highlight,
  sectionRef,
}: {
  id: string;
  title: string;
  action?: ReactNode;
  children: ReactNode;
  highlight?: boolean;
  sectionRef?: React.Ref<HTMLElement>;
}) {
  return (
    <section
      ref={sectionRef}
      aria-labelledby={id}
      className={cn(
        "scroll-mt-4 rounded-lg border-t border-border pt-5 transition-[background-color,box-shadow] duration-500 first:border-t-0 first:pt-0",
        highlight && "bg-primary-soft/60 shadow-[0_0_0_8px_var(--color-primary-soft)]",
      )}
    >
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3
          id={id}
          className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground"
        >
          {title}
        </h3>
        {action}
      </div>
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

const TONE_DOT = {
  default: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
} as const;

function Body({ d, focusCommission }: { d: OrderDetail; focusCommission: boolean }) {
  const o = d.order;
  const { markPaid } = useSalesMutations();
  const can = useCan();
  const [paying, setPaying] = useState(false);
  const [flash, setFlash] = useState(false);
  const commissionRef = useRef<HTMLElement>(null);
  const p = PAYMENT[o.payment];
  const c = COMMISSION_STATUS[d.commission.status];
  const outstanding = o.payment === "refunded" ? 0 : o.amount - o.paid;

  async function pay() {
    setPaying(true);
    try {
      await markPaid(o.id);
      toast.success("Payment recorded.", {
        description: `${o.id} · ${formatCurrency(outstanding)} · awaiting verification by TST`,
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't record the payment.");
    } finally {
      setPaying(false);
    }
  }

  function viewCommission() {
    commissionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    setFlash(true);
    window.setTimeout(() => setFlash(false), 1400);
  }
  // Opened from "View commission" in the table: jump straight there once it's rendered.
  useEffect(() => {
    if (!focusCommission) return;
    const t = window.setTimeout(viewCommission, 350);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on open
  }, []);

  return (
    <>
      <div className="border-b border-border px-6 py-5 pr-12">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <SheetTitle className="font-mono text-base">{o.id}</SheetTitle>
            <SheetDescription>
              {o.course} · {orderDateTime(o.date)}
            </SheetDescription>
          </div>
          <ToneBadge tone={p.tone} label={p.label} />
        </div>
        <p
          className={cn(
            "tabular mt-4 text-2xl font-semibold tracking-[-0.01em]",
            o.payment === "refunded" && "text-muted-foreground line-through",
          )}
        >
          {formatCurrency(o.amount)}
        </p>
        <p className="text-xs text-muted-foreground">
          {o.customer} · your commission{" "}
          <span
            className={cn(
              "font-medium",
              o.payment === "refunded" ? "text-destructive" : "text-success",
            )}
          >
            {formatCurrency(o.commission)}
          </span>
        </p>
        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Order actions">
          <Button asChild size="sm" variant="outline" className="h-8">
            <Link to="/sales-agent/customers/$id" params={{ id: d.customerId }}>
              <UserRound className="size-3.5" />
              View Customer
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline" className="h-8">
            <Link
              to="/sales-agent/customers/$id"
              params={{ id: d.customerId }}
              search={{ tab: "courses" }}
            >
              <BookOpen className="size-3.5" />
              View Course
            </Link>
          </Button>
          <Button size="sm" variant="outline" className="h-8" onClick={viewCommission}>
            <Coins className="size-3.5" />
            View Commission
          </Button>
        </div>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
        <Section id="order-info" title="Order information">
          <dl>
            <Row label="Order ID">
              <span className="font-mono text-xs">{o.id}</span>
            </Row>
            <Row label="Placed">{orderDateTime(o.date)}</Row>
            <Row label="Status">
              <ToneBadge tone={p.tone} label={p.label} />
            </Row>
            {o.notes ? (
              <Row label="Notes">
                <span className="block max-w-[260px] text-left font-normal sm:text-right">
                  {o.notes}
                </span>
              </Row>
            ) : null}
          </dl>
        </Section>

        <Section id="order-customer" title="Customer">
          <dl>
            <Row label="Name">
              <Link
                to="/sales-agent/customers/$id"
                params={{ id: d.customerId }}

                className="text-primary hover:underline"
              >
                {d.customer.name}
              </Link>
            </Row>
            <Row label="Customer ID">
              <span className="font-mono text-xs">{d.customerId}</span>
            </Row>
            <Row label="Phone">
              <span className="tabular">{d.customer.phone}</span>
            </Row>
            <Row label="Email">
              {d.customer.email ?? (
                <span className="font-normal text-muted-foreground">Not provided</span>
              )}
            </Row>
            <Row label="Customer since">{longDate(d.customer.since)}</Row>
          </dl>
        </Section>

        <Section id="order-course" title="Course">
          <dl>
            <Row label="Course">{o.course}</Row>
            <Row label="Enrollment">
              {d.enrollment ? (
                <ToneBadge
                  tone={ENROLLMENT_STATUS[d.enrollment.status].tone}
                  label={ENROLLMENT_STATUS[d.enrollment.status].label}
                />
              ) : (
                <span className="font-normal text-muted-foreground">
                  {o.payment === "refunded" ? "Cancelled — refunded" : "—"}
                </span>
              )}
            </Row>
            {d.enrollment?.startsAt ? (
              <Row label="Proposed start">
                {longDate(d.enrollment.startsAt)}
                {d.enrollment.endsAt &&
                longDate(d.enrollment.endsAt) !== longDate(d.enrollment.startsAt)
                  ? ` – ${longDate(d.enrollment.endsAt)}`
                  : ""}
                <span className="block text-xs font-normal text-muted-foreground">
                  LMS schedule not verified
                </span>
              </Row>
            ) : null}
          </dl>
        </Section>

        <Section
          id="order-payment"
          title="Payment"
          action={
            (o.payment === "pending" || o.payment === "partial") && can("orders.create") ? (
              <Button
                size="sm"
                className="h-7 text-xs"
                disabled={paying}
                onClick={() => void pay()}
              >
                {paying ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Wallet className="size-3.5" />
                )}
                Mark as paid
              </Button>
            ) : null
          }
        >
          <dl>
            <Row label="Method">{METHOD_LABEL[o.method]}</Row>
            <Row label="Subtotal">
              <span className="tabular">{formatCurrency(o.listPrice)}</span>
            </Row>
            <Row label="Discount">
              <span className="tabular font-normal text-muted-foreground">
                {o.discount ? `− ${formatCurrency(o.discount)}` : formatCurrency(0)}
              </span>
            </Row>
            <Row label="Final amount">
              <span className="tabular">{formatCurrency(o.amount)}</span>
            </Row>
            <Row label="Received">
              <span className="tabular">{formatCurrency(o.paid)}</span>
            </Row>
            {outstanding > 0 ? (
              <Row label="Outstanding">
                <span className="tabular text-warning">{formatCurrency(outstanding)}</span>
              </Row>
            ) : null}
            {o.payment === "refunded" ? (
              <Row label="Refunded">
                <span className="text-destructive">
                  {o.refundedAt ? longDate(o.refundedAt) : ""}
                  {o.refundReason ? (
                    <span className="block text-xs font-normal">{o.refundReason}</span>
                  ) : null}
                </span>
              </Row>
            ) : null}
          </dl>
        </Section>

        <Section
          id="order-commission"
          title="Commission"
          sectionRef={commissionRef}
          highlight={flash}
        >
          <dl>
            <Row label="Amount">
              <span
                className={cn(
                  "tabular",
                  o.payment === "refunded" ? "text-destructive line-through" : "text-success",
                )}
              >
                {formatCurrency(d.commission.amount)}
              </span>
            </Row>
            <Row label="Rate">{d.commission.rate}% of the final amount</Row>
            <Row label="Status">
              <ToneBadge tone={c.tone} label={c.label} />
            </Row>
            {o.payment !== "refunded" ? (
              <>
                <Row label={d.commission.status === "pending" ? "Available on" : "Available"}>
                  {longDate(d.commission.availableAt)}
                </Row>
                <Row label="Payout">
                  {d.commission.paidAt ? (
                    `${longDate(d.commission.paidAt)}${d.commission.payoutId ? ` · ${d.commission.payoutId}` : ""}`
                  ) : d.commission.status === "available" ? (
                    <Link to="/sales-agent/wallet" className="text-primary hover:underline">
                      In your wallet
                    </Link>
                  ) : (
                    <span className="font-normal text-muted-foreground">
                      After it becomes available
                    </span>
                  )}
                </Row>
              </>
            ) : null}
          </dl>
        </Section>

        <Section id="order-timeline" title="Timeline">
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
                  <p className="mt-0.5 text-[11px] text-subtle-foreground">
                    {t.upcoming && t.title.startsWith("Awaiting") ? "Now" : orderDateTime(t.at)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </Section>
      </div>
    </>
  );
}

export function OrderDrawer({
  id,
  focusCommission = false,
  onClose,
}: {
  id: string | null;
  focusCommission?: boolean;
  onClose: () => void;
}) {
  const q = useSalesOrder(id);
  return (
    <Sheet open={Boolean(id)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-card p-0 sm:max-w-lg">
        {q.error ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Order</SheetTitle>
            <ErrorState onRetry={q.refetch} />
          </div>
        ) : q.loading ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading order</SheetTitle>
            <Skeleton className="h-8 w-40" />
            <Skeleton className="h-10 w-56" />
            <Skeleton className="h-72" />
          </div>
        ) : !q.data ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Order not found</SheetTitle>
            <EmptyState title="Order not found" description="Check the order ID and try again." />
          </div>
        ) : (
          <Body key={q.data.order.id} d={q.data} focusCommission={focusCommission} />
        )}
      </SheetContent>
    </Sheet>
  );
}
