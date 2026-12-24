import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { AlertCircle, BookOpen, Clock, CreditCard, ListChecks, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/common/states";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { StudentOrder } from "@/api/learner";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { CourseCover } from "../dashboard/CourseCover";
import { dateTime, ENROLLMENT_STATUS, ORDER_STATUS } from "../studentMeta";

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = `ord-${title.toLowerCase().replace(/\W+/g, "-")}`;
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

const muted = (text: string) => <span className="font-normal text-muted-foreground">{text}</span>;

function Body({ o }: { o: StudentOrder }) {
  const st = ORDER_STATUS[o.status];
  const t = o.transaction;
  const noteTone =
    o.status === "pending"
      ? "bg-warning-soft/70"
      : o.status === "cancelled"
        ? "bg-destructive-soft/60"
        : "bg-muted";
  const NoteIcon =
    o.status === "pending" ? Clock : o.status === "refunded" ? RotateCcw : AlertCircle;
  return (
    <>
      <div className="border-b border-border px-6 py-5 pr-12">
        <div className="flex items-start gap-3">
          <CourseCover course={o} size="xs" className="size-11 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1">
            <SheetTitle className="text-base leading-snug">
              Order <span className="font-mono">{o.id}</span>
            </SheetTitle>
            <SheetDescription className="text-xs">{o.course}</SheetDescription>
          </div>
          <ToneBadge tone={st.tone} label={st.label} />
        </div>
        <p className="tabular mt-4 text-2xl font-semibold tracking-[-0.02em]">
          {formatCurrency(o.total)}
          {o.discount ? (
            <span className="ml-2 text-sm font-normal text-muted-foreground line-through">
              {formatCurrency(o.fee)}
            </span>
          ) : null}
        </p>
        {o.note ? (
          <p className={cn("mt-4 flex gap-2.5 rounded-lg p-3 text-xs", noteTone)}>
            <NoteIcon
              className={cn(
                "mt-px size-4 shrink-0",
                o.status === "cancelled" ? "text-destructive" : "text-muted-foreground",
              )}
            />
            {o.note}
          </p>
        ) : null}
        <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Order actions">
          {o.courseId && (o.enrollmentStatus === "active" || o.enrollmentStatus === "completed") ? (
            <Button asChild size="sm" className="h-8">
              <Link to="/student/courses/$courseId" params={{ courseId: o.courseId }}>
                <BookOpen className="size-3.5" />
                View Course
              </Link>
            </Button>
          ) : null}
          {o.enrollmentId ? (
            <Button asChild size="sm" variant="outline" className="h-8">
              <Link to="/student/enrollments" search={{ enrollment: o.enrollmentId }}>
                <ListChecks className="size-3.5" />
                View Enrollment
              </Link>
            </Button>
          ) : null}
          {o.transaction.id ? (
            <Button asChild size="sm" variant="outline" className="h-8">
              <Link to="/student/payments" search={{ q: o.id }}>
                <CreditCard className="size-3.5" />
                View Payments
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
        <Section title="Order">
          <dl>
            <Row label="Order ID">
              <span className="font-mono text-xs">{o.id}</span>
            </Row>
            <Row label="Course">{o.course}</Row>
            <Row label="Order date">{dateTime(o.placedAt)}</Row>
            <Row label="Course fee">
              <span className="tabular">{formatCurrency(o.fee)}</span>
            </Row>
            {o.discount ? (
              <Row label="Discount">
                <span className="tabular text-success">−{formatCurrency(o.discount)}</span>
                {o.discountLabel ? (
                  <span className="block text-xs font-normal text-muted-foreground">
                    {o.discountLabel}
                  </span>
                ) : null}
              </Row>
            ) : null}
            <Row label="Amount">
              <span className="tabular font-semibold">{formatCurrency(o.total)}</span>
            </Row>
          </dl>
        </Section>

        <Section title="Payment">
          <dl>
            <Row label="Payment status">
              <ToneBadge tone={st.tone} label={st.label} />
            </Row>
            <Row label="Payment method">{o.method || muted("—")}</Row>
            <Row label="Paid so far">
              <span className="tabular">{formatCurrency(o.paid)}</span>
            </Row>
            {t.paidAt ? <Row label="Paid">{dateTime(t.paidAt)}</Row> : null}
            {t.refundedAt ? (
              <Row label="Refunded">
                {dateTime(t.refundedAt)}
                <span className="block text-xs font-normal text-muted-foreground">
                  {formatCurrency(o.refunded)} returned
                </span>
              </Row>
            ) : null}
            {o.cancelledAt ? <Row label="Cancelled">{dateTime(o.cancelledAt)}</Row> : null}
          </dl>
        </Section>

        <Section title="Transaction">
          <dl>
            <Row label="Payment reference">
              {t.id ? <span className="font-mono text-xs">{t.id}</span> : muted("No payment yet")}
            </Row>
            <Row label="Channel">{t.gateway || muted("—")}</Row>
            <Row label="Gateway reference">
              {t.reference ? <span className="tabular text-xs">{t.reference}</span> : muted("—")}
            </Row>
            {t.refundId ? (
              <Row label="Refund ID">
                <span className="font-mono text-xs">{t.refundId}</span>
              </Row>
            ) : null}
          </dl>
        </Section>

        <Section title="Enrollment">
          {o.enrollmentId && o.enrollmentStatus ? (
            <dl>
              <Row label="Enrollment ID">
                <Link
                  to="/student/enrollments"
                  search={{ enrollment: o.enrollmentId }}
                  className="font-mono text-xs text-primary hover:underline"
                >
                  {o.enrollmentId}
                </Link>
              </Row>
              <Row label="Status">
                <ToneBadge
                  tone={ENROLLMENT_STATUS[o.enrollmentStatus].tone}
                  label={ENROLLMENT_STATUS[o.enrollmentStatus].label}
                />
              </Row>
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">
              {o.status === "cancelled"
                ? "No enrollment was created because the order was cancelled."
                : "No enrollment is linked to this order yet — TST enrolls you once it's paid."}
            </p>
          )}
        </Section>
      </div>
    </>
  );
}

export function StudentOrderDrawer({
  id,
  orders,
  onClose,
}: {
  id: string | null;
  /** Undefined while loading. */
  orders: StudentOrder[] | undefined;
  onClose: () => void;
}) {
  const o = orders?.find((x) => x.id === id);
  return (
    <Sheet open={Boolean(id)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-card p-0 sm:max-w-lg">
        {!orders ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading order</SheetTitle>
            <Skeleton className="h-10 w-56" />
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-72" />
          </div>
        ) : !o ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Order not found</SheetTitle>
            <EmptyState title="Order not found" description="Check the order ID and try again." />
          </div>
        ) : (
          <Body o={o} />
        )}
      </SheetContent>
    </Sheet>
  );
}
