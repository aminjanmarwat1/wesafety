import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Ban,
  BookOpen,
  CircleCheck,
  CircleX,
  Coins,
  CreditCard,
  Download,
  FileText,
  GraduationCap,
  Handshake,
  Loader2,
  Megaphone,
  Printer,
  RotateCcw,
  ShoppingCart,
  StickyNote,
  UserRound,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer } from "@/components/layout/PageContainer";
import { DataCard } from "@/components/common/StatCard";
import { EmptyState, ErrorState } from "@/components/common/states";
import type { ApiOrderItem, OrderDetail, OrderEvent } from "@/api/orders";
import type { ApiPayment } from "@/api/payments";
import { orderErrorMessage, useOrder, useOrderMutations } from "@/hooks/useAdminOrders";
import { useCan } from "@/hooks/useCan";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { useBreadcrumbLabel } from "../breadcrumbContext";
import { RejectPaymentDialog } from "./OrderDialogs";
import { OrderStatusBadge } from "./OrderStatusBadge";
import {
  PAYMENT_ROW_STATUS,
  PAYMENT_STATUS_LABEL,
  canCancel,
  canComplete,
  canRecordPayment,
  canRefund,
  formatDateTime,
} from "./orderMeta";
import { useOrderActions } from "./useOrderActions";

function Row({
  label,
  children,
  strong,
}: {
  label: string;
  children: ReactNode;
  strong?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "text-right",
          strong ? "font-semibold text-foreground" : "font-medium text-foreground",
        )}
      >
        {children}
      </dd>
    </div>
  );
}

const EVENT_ICON: Record<OrderEvent["kind"], { icon: ReactNode; tone: string }> = {
  created: { icon: <ShoppingCart className="size-4" />, tone: "bg-primary-soft text-primary" },
  payment: {
    icon: <CreditCard className="size-4" />,
    tone: "bg-warning-soft text-warning-foreground",
  },
  paid: { icon: <CircleCheck className="size-4" />, tone: "bg-success-soft text-success" },
  failed: { icon: <CircleX className="size-4" />, tone: "bg-destructive-soft text-destructive" },
  enrollment: { icon: <BookOpen className="size-4" />, tone: "bg-info-soft text-info" },
  refund: { icon: <RotateCcw className="size-4" />, tone: "bg-destructive-soft text-destructive" },
  cancel: { icon: <Ban className="size-4" />, tone: "bg-muted text-muted-foreground" },
  note: { icon: <StickyNote className="size-4" />, tone: "bg-muted text-muted-foreground" },
};

function Timeline({ events }: { events: OrderEvent[] }) {
  if (events.length === 0) {
    return <p className="text-sm text-muted-foreground">No activity recorded yet.</p>;
  }
  const sorted = [...events].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <ol>
      {sorted.map((event, index) => {
        const { icon, tone } = EVENT_ICON[event.kind] ?? EVENT_ICON.note;
        return (
          <li key={event.id} className="relative flex gap-3 pb-5 last:pb-0">
            {index < sorted.length - 1 ? (
              <span
                className="absolute bottom-0 left-4 top-9 w-px bg-border print:hidden"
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
              <p className="text-sm text-foreground">{event.text}</p>
              <p className="text-xs text-muted-foreground">
                {formatDateTime(event.at)} · {event.actor}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Courses on the order with the price charged and the linked enrollment. */
function ItemsTable({
  detail,
  canEnroll,
  enrolling,
  onEnroll,
}: {
  detail: OrderDetail;
  canEnroll: boolean;
  enrolling: number | null;
  onEnroll: (item: ApiOrderItem) => void;
}) {
  const paid = detail.order.status === "confirmed" || detail.order.status === "completed";
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
            <th className="px-5 py-2.5 font-medium">Course</th>
            <th className="px-3 py-2.5 text-right font-medium">Price</th>
            <th className="px-3 py-2.5 text-right font-medium">Qty</th>
            <th className="px-3 py-2.5 text-right font-medium">Total</th>
            <th className="px-5 py-2.5 font-medium">Enrollment</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {detail.items.map((item) => (
            <tr key={item.id} data-testid={`order-item-${item.id}`}>
              <td className="px-5 py-3">
                <Link
                  to="/admin/courses/$id"
                  params={{ id: String(item.courseId) }}
                  className="font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
                >
                  {item.courseTitle}
                </Link>
                <p className="text-xs text-muted-foreground">
                  <span className="font-mono">{item.courseCode}</span>
                  {item.priceOverridden && item.listPrice !== null
                    ? ` · list price ${formatCurrency(item.listPrice)}`
                    : ""}
                </p>
              </td>
              <td className="tabular px-3 py-3 text-right">
                {formatCurrency(item.unitPrice)}
                {item.discount > 0 ? (
                  <p className="text-xs text-success">−{formatCurrency(item.discount)}</p>
                ) : null}
              </td>
              <td className="tabular px-3 py-3 text-right">{item.quantity}</td>
              <td className="tabular px-3 py-3 text-right font-medium">{formatCurrency(item.total)}</td>
              <td className="px-5 py-3">
                {item.enrollment ? (
                  <div>
                    <Link
                      to="/admin/enrollments/$id"
                      params={{ id: item.enrollment.id }}
                      className="font-mono text-xs outline-none hover:text-primary hover:underline focus-visible:underline"
                    >
                      {item.enrollment.id}
                    </Link>
                    <p className="text-xs capitalize text-muted-foreground">{item.enrollment.status}</p>
                  </div>
                ) : canEnroll && paid ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 print:hidden"
                    disabled={enrolling !== null}
                    onClick={() => onEnroll(item)}
                  >
                    {enrolling === item.id ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <GraduationCap className="size-3.5" />
                    )}
                    Enroll
                  </Button>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    {paid ? "Not enrolled" : "After payment"}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Payments and refunds recorded against the order (never deleted). */
function PaymentsLedger({
  payments,
  canVerify,
  onVerify,
  onReject,
}: {
  payments: ApiPayment[];
  canVerify: boolean;
  onVerify: (payment: ApiPayment) => void;
  onReject: (payment: ApiPayment) => void;
}) {
  if (payments.length === 0) {
    return (
      <EmptyState
        className="py-8"
        icon={<Wallet className="size-5" />}
        title="No payments yet"
        description="Payments appear here once they are recorded."
      />
    );
  }
  return (
    <ul className="divide-y divide-border">
      {payments.map((p) => {
        const meta = PAYMENT_ROW_STATUS[p.status];
        const refund = p.type === "refund";
        return (
          <li
            key={p.id}
            data-testid={`payment-${p.id}`}
            className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <p className="text-sm font-medium">
                {refund ? "Refund" : "Payment"} · <span className="font-mono text-xs">{p.id}</span>
              </p>
              <p className="text-xs text-muted-foreground">
                {p.methodLabel} · {formatDateTime(p.paidAt ?? p.createdAt)}
                {p.createdBy ? ` · ${p.createdBy}` : ""}
                {refund && p.parentId ? ` · for ${p.parentId}` : ""}
              </p>
              {p.reason ? <p className="text-xs text-muted-foreground">Reason: {p.reason}</p> : null}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <div className="text-right">
                <p className={cn("tabular text-sm font-semibold", refund && "text-destructive")}>
                  {refund ? "−" : ""}
                  {formatCurrency(p.amount)}
                </p>
                {!refund && p.refundedAmount > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {formatCurrency(p.refundedAmount)} refunded
                  </p>
                ) : null}
              </div>
              {refund ? (
                <span className="rounded-full bg-destructive-soft px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-destructive">
                  Refund
                </span>
              ) : (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide",
                    meta.className,
                  )}
                >
                  {meta.label}
                </span>
              )}
              {!refund && p.status === "pending" && canVerify ? (
                <span className="flex gap-1 print:hidden">
                  <Button size="sm" className="h-8" onClick={() => onVerify(p)}>
                    Verify
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-destructive hover:text-destructive"
                    onClick={() => onReject(p)}
                  >
                    Reject
                  </Button>
                </span>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Details({
  detail,
  onAction,
}: {
  detail: OrderDetail;
  onAction: ReturnType<typeof useOrderActions>["run"];
}) {
  const { order, customer, items, payments } = detail;
  const can = useCan();
  const { confirmPayment, enrollItem } = useOrderMutations();
  const [verifying, setVerifying] = useState<ApiPayment | null>(null);
  const [rejecting, setRejecting] = useState<ApiPayment | null>(null);
  const [enrolling, setEnrolling] = useState<number | null>(null);
  const net = order.amountPaid - order.amountRefunded;

  async function enroll(item: ApiOrderItem) {
    setEnrolling(item.id);
    try {
      await enrollItem(order.id, item.id);
      toast.success(`${customer.name} enrolled in ${item.courseTitle}.`);
    } catch (error) {
      toast.error(orderErrorMessage(error, "Couldn't create the enrollment."));
    } finally {
      setEnrolling(null);
    }
  }

  return (
    <>
      {/* Print-only letterhead */}
      <div className="mb-6 hidden items-start justify-between border-b border-border pb-4 print:flex">
        <div>
          <p className="text-lg font-semibold">TST Partner — Education Platform</p>
          <p className="text-xs text-muted-foreground">
            Order summary · printed {formatDateTime(new Date().toISOString())}
          </p>
        </div>
        <p className="font-mono text-sm font-semibold">{order.id}</p>
      </div>

      <section className="mb-6 flex flex-col gap-4 rounded-xl border border-border bg-card p-5 shadow-card sm:p-6 lg:flex-row lg:items-center lg:justify-between print:border-0 print:p-0 print:shadow-none">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-xl font-semibold tracking-tight sm:text-2xl">
              {order.id}
            </h1>
            <OrderStatusBadge order={order} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {formatDateTime(order.placedAt)} · {order.studentName} · {order.courseTitle ?? "—"}
            {order.itemCount > 1 ? ` +${order.itemCount - 1} more` : ""}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2 print:hidden">
          <Button asChild variant="ghost" size="sm">
            <Link to="/admin/orders">
              <ArrowLeft className="size-4" />
              All orders
            </Link>
          </Button>
          <Button variant="outline" size="sm" onClick={() => onAction("print", order)}>
            <Printer className="size-4" />
            Print
          </Button>
          <Button variant="outline" size="sm" onClick={() => onAction("export", order)}>
            <Download className="size-4" />
            Export
          </Button>
          {can("payments.create") && canRecordPayment(order) ? (
            <Button variant="outline" size="sm" onClick={() => onAction("payment", order)}>
              <CreditCard className="size-4" />
              Record payment
            </Button>
          ) : null}
          {can("orders.edit") && canComplete(order) ? (
            <Button variant="outline" size="sm" onClick={() => onAction("complete", order)}>
              <CircleCheck className="size-4" />
              Mark completed
            </Button>
          ) : null}
          {can("orders.cancel") && canCancel(order) ? (
            <Button
              variant="outline"
              size="sm"
              className="text-destructive hover:text-destructive"
              onClick={() => onAction("cancel", order)}
            >
              <Ban className="size-4" />
              Cancel order
            </Button>
          ) : null}
          {can("orders.refund") && canRefund(order) ? (
            <Button size="sm" onClick={() => onAction("refund", order)}>
              <RotateCcw className="size-4" />
              Refund
            </Button>
          ) : null}
        </div>
      </section>

      {order.pendingAmount > 0 ? (
        <p className="mb-6 flex items-start gap-2 rounded-lg border border-warning/25 bg-warning-soft px-4 py-3 text-sm text-warning-foreground">
          <CreditCard className="mt-0.5 size-4 shrink-0" />
          {formatCurrency(order.pendingAmount)} is awaiting verification. It counts towards the
          order once a payment is verified.
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3 print:grid-cols-2">
        <div className="space-y-4 xl:col-span-2">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <DataCard title="Order information">
              <dl>
                <Row label="Order ID">
                  <span className="font-mono">{order.id}</span>
                </Row>
                <Row label="Status">
                  <OrderStatusBadge order={order} />
                </Row>
                <Row label="Payment status">{PAYMENT_STATUS_LABEL[order.paymentStatus]}</Row>
                <Row label="Placed">{formatDateTime(order.placedAt)}</Row>
                <Row label="Source">{order.sourceLabel}</Row>
                {order.completedAt ? <Row label="Completed">{formatDateTime(order.completedAt)}</Row> : null}
                {order.cancelledAt ? <Row label="Cancelled">{formatDateTime(order.cancelledAt)}</Row> : null}
                {order.cancelReason ? <Row label="Cancel reason">{order.cancelReason}</Row> : null}
                {order.notes ? <Row label="Notes">{order.notes}</Row> : null}
              </dl>
            </DataCard>
            <DataCard title="Payment">
              <dl>
                <Row label="Subtotal">{formatCurrency(order.subtotal)}</Row>
                {order.discount > 0 ? (
                  <Row label={order.couponCode ? `Discount (${order.couponCode})` : "Discount"}>
                    <span className="text-success">−{formatCurrency(order.discount)}</span>
                  </Row>
                ) : null}
                {order.tax > 0 ? <Row label="Tax">{formatCurrency(order.tax)}</Row> : null}
                <Row label="Total" strong>
                  {formatCurrency(order.total)}
                </Row>
                <Row label="Paid">{formatCurrency(order.amountPaid)}</Row>
                {order.amountRefunded > 0 ? (
                  <>
                    <Row label="Refunded">
                      <span className="text-destructive">
                        −{formatCurrency(order.amountRefunded)}
                      </span>
                    </Row>
                    <Row label="Net received" strong>
                      {formatCurrency(net)}
                    </Row>
                  </>
                ) : null}
                {order.amountDue > 0 && order.status !== "cancelled" ? (
                  <Row label="Balance due" strong>
                    <span className="text-warning-foreground">{formatCurrency(order.amountDue)}</span>
                  </Row>
                ) : null}
                <div className="my-2 border-t border-border" />
                <Row label="Method">{order.paymentMethodLabel ?? "—"}</Row>
                <Row label="Paid on">{order.paidAt ? formatDateTime(order.paidAt) : "Not paid"}</Row>
                <Row label="Transaction">
                  <span className="font-mono text-xs">{order.transactionRef ?? "—"}</span>
                </Row>
              </dl>
            </DataCard>
          </div>

          <DataCard
            title="Courses"
            description={`${items.length} ${items.length === 1 ? "item" : "items"} · prices as charged`}
            padded={false}
          >
            <ItemsTable
              detail={detail}
              canEnroll={can("enrollments.create") && can("orders.edit")}
              enrolling={enrolling}
              onEnroll={(item) => void enroll(item)}
            />
          </DataCard>

          {detail.paymentsVisible ? (
            <DataCard title="Payments" description="Payments and refunds — records are never deleted" padded={false}>
              <PaymentsLedger
                payments={payments}
                canVerify={can("payments.create")}
                onVerify={setVerifying}
                onReject={setRejecting}
              />
            </DataCard>
          ) : null}

          <DataCard title="Timeline" description="Everything that happened to this order">
            <Timeline events={detail.events} />
          </DataCard>
        </div>

        <div className="space-y-4">
          <DataCard title="Student">
            <div className="flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
                <UserRound className="size-4" />
              </span>
              <div className="min-w-0">
                <Link
                  to="/admin/students/$id"
                  params={{ id: customer.id }}
                  className="font-medium outline-none hover:text-primary hover:underline focus-visible:underline"
                >
                  {customer.name}
                </Link>
                <p className="text-xs text-muted-foreground">{customer.id}</p>
                <p className="truncate text-sm text-muted-foreground">{customer.email}</p>
                {customer.phone ? (
                  <p className="text-sm text-muted-foreground">{customer.phone}</p>
                ) : null}
              </div>
            </div>
          </DataCard>

          <DataCard title="Affiliate attribution">
            {order.affiliate ? (
              <div className="flex items-start gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300">
                  <Megaphone className="size-4" />
                </span>
                <div>
                  <p className="font-medium">{order.affiliate.name}</p>
                  <p className="text-xs text-muted-foreground">
                    Referral code <span className="font-mono">{order.affiliate.code}</span>
                  </p>
                  {order.referralId ? (
                    <p className="text-xs text-muted-foreground">
                      Referral{" "}
                      <Link to="/admin/referrals/$id" params={{ id: order.referralId }} className="font-mono hover:text-primary hover:underline">
                        {order.referralId}
                      </Link>
                      {order.attributedAt ? ` · attributed ${formatDateTime(order.attributedAt)}` : ""}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Not referred by an affiliate.</p>
            )}
          </DataCard>

          <DataCard title="Sales agent">
            {order.salesAgent ? (
              <div className="flex items-start gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">
                  <Handshake className="size-4" />
                </span>
                <p className="font-medium">{order.salesAgent.name}</p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No sales agent on this order.</p>
            )}
          </DataCard>

          <DataCard title="Commission" padded={false}>
            <EmptyState
              className="py-8"
              icon={<Coins className="size-5" />}
              title="Not calculated here"
              description="Commissions are calculated in the Commissions module. The attribution above is kept on the order for it."
            />
          </DataCard>
        </div>
      </div>

      <ConfirmDialog
        open={verifying !== null}
        onOpenChange={(open) => !open && setVerifying(null)}
        title={`Verify payment ${verifying?.id ?? ""}?`}
        description={`${formatCurrency(verifying?.amount ?? 0)} via ${verifying?.methodLabel ?? ""} will count towards ${order.id}. The student is not enrolled automatically.`}
        confirmLabel="Verify payment"
        onConfirm={async () => {
          const payment = verifying!;
          try {
            await confirmPayment(payment.id);
          } catch (error) {
            toast.error(orderErrorMessage(error, "Couldn't verify the payment."));
            throw error;
          }
          toast.success(`Payment ${payment.id} verified.`);
        }}
      />
      <RejectPaymentDialog payment={rejecting} orderId={order.id} onClose={() => setRejecting(null)} />
    </>
  );
}

export function OrderDetailsPage({
  id,
  autoPrint,
  onPrinted,
}: {
  id: string;
  autoPrint: boolean;
  onPrinted: () => void;
}) {
  const order = useOrder(id);
  const detail = order.data;
  const actions = useOrderActions({
    printInPlace: true,
    hasEnrollments: !!detail?.items.some((i) => i.enrollment && i.enrollment.status !== "cancelled"),
  });
  useBreadcrumbLabel(id, detail?.order.id);

  // "Print" from the list opens this page with ?print=true: print once the order has loaded.
  const printed = useRef(false);
  useEffect(() => {
    if (!autoPrint || !detail || printed.current) return;
    printed.current = true;
    const timer = setTimeout(() => {
      window.print();
      onPrinted();
    }, 300);
    return () => clearTimeout(timer);
  }, [autoPrint, detail, onPrinted]);

  return (
    <PageContainer className="print:max-w-none print:p-0">
      {order.loading ? (
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-28 rounded-xl" />
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Skeleton className="h-96 rounded-xl xl:col-span-2" />
            <Skeleton className="h-96 rounded-xl" />
          </div>
        </div>
      ) : order.error ? (
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <ErrorState onRetry={order.refetch} />
        </div>
      ) : !detail ? (
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <EmptyState
            icon={<FileText className="size-5" />}
            title="Order not found"
            description={`There's no order with ID ${id}.`}
            action={
              <Button asChild variant="outline" size="sm">
                <Link to="/admin/orders">Back to all orders</Link>
              </Button>
            }
          />
        </div>
      ) : (
        <Details detail={detail} onAction={actions.run} />
      )}
      {actions.dialogs}
    </PageContainer>
  );
}
