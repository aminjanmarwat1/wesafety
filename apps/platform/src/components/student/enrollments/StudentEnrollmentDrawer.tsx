import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { AlertCircle, BookOpen, Clock, PlayCircle, ReceiptText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/common/states";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { StudentEnrollment } from "@/api/learner";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { CourseCover } from "../dashboard/CourseCover";
import { dateTime, dayDate, ENROLLMENT_STATUS, LMS_STATE, PAYMENT_STATUS } from "../studentMeta";

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = `enr-${title.toLowerCase().replace(/\W+/g, "-")}`;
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

const DOT = {
  default: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
} as const;

function Body({ e }: { e: StudentEnrollment }) {
  const st = ENROLLMENT_STATUS[e.status];
  const pay = e.payment ? PAYMENT_STATUS[e.payment.status] : null;
  const viewable = e.access === "open" || e.access === "read_only";
  const future = (iso: string) => new Date(iso).getTime() > Date.now();

  return (
    <>
      <div className="border-b border-border px-6 py-5 pr-12">
        <div className="flex items-start gap-3">
          <CourseCover course={e} size="xs" className="size-11 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1">
            <SheetTitle className="text-base leading-snug">{e.course}</SheetTitle>
            <SheetDescription className="text-xs">
              {e.awardingBody} · <span className="font-mono">{e.id}</span>
            </SheetDescription>
          </div>
          <ToneBadge tone={st.tone} label={st.label} />
        </div>

        {e.access === "locked" ? (
          <div
            className={cn(
              "mt-5 flex gap-2.5 rounded-lg p-3 text-xs",
              e.status === "cancelled" ? "bg-destructive-soft/60" : "bg-warning-soft/70",
            )}
          >
            {e.status === "cancelled" ? (
              <AlertCircle className="mt-px size-4 shrink-0 text-destructive" />
            ) : (
              <Clock className="mt-px size-4 shrink-0 text-warning-foreground" />
            )}
            <p>{e.accessNote}</p>
          </div>
        ) : (
          <div className="mt-5 rounded-lg bg-surface/70 p-3">
            <p className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium">Online learning</span>
              <ToneBadge tone={LMS_STATE[e.lms.state].tone} label={LMS_STATE[e.lms.state].label} />
            </p>
            <p className="mt-1.5 text-xs text-muted-foreground">
              {e.lms.note ??
                "Lessons, materials and your progress are in the TST online learning system."}
            </p>
          </div>
        )}

        <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Enrollment actions">
          {e.access === "open" ? (
            <Button asChild size="sm" className="h-8">
              <Link to="/student/courses/$courseId" params={{ courseId: e.courseId }}>
                <PlayCircle className="size-3.5" />
                Go to Course
              </Link>
            </Button>
          ) : null}
          {viewable ? (
            <Button asChild size="sm" variant="outline" className="h-8">
              <Link to="/student/courses/$courseId" params={{ courseId: e.courseId }}>
                <BookOpen className="size-3.5" />
                View Course
              </Link>
            </Button>
          ) : null}
          {e.order ? (
            <Button asChild size="sm" variant="outline" className="h-8">
              <Link to="/student/orders" search={{ order: e.order.id }}>
                <ReceiptText className="size-3.5" />
                View Order
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
        <Section title="Enrollment">
          <dl>
            <Row label="Enrollment ID">
              <span className="font-mono text-xs">{e.id}</span>
            </Row>
            <Row label="Course">{e.course}</Row>
            <Row label="Enrollment date">{dateTime(e.enrolledAt)}</Row>
            {e.startsAt && e.status !== "cancelled" ? (
              <Row label={future(e.startsAt) ? "Course opens" : "Course opened"}>
                {dayDate(e.startsAt)}
              </Row>
            ) : null}
            <Row label="Status">
              <ToneBadge tone={st.tone} label={st.label} />
            </Row>
            <Row label="Online learning">
              {e.status === "cancelled" ? "—" : LMS_STATE[e.lms.state].label}
            </Row>
            {e.completedAt ? <Row label="Completed">{dayDate(e.completedAt)}</Row> : null}
            {e.certificate.offered ? (
              <Row label="Certificate">Issued through the LMS — status not available here yet</Row>
            ) : null}
          </dl>
        </Section>

        {e.order ? (
          <Section title="Order">
            <dl>
              <Row label="Order ID">
                <span className="font-mono text-xs">{e.order.id}</span>
              </Row>
              <Row label="Placed">{dateTime(e.order.placedAt)}</Row>
              <Row label="Course fee">
                <span className="tabular">{formatCurrency(e.order.fee)}</span>
              </Row>
              {e.order.discount ? (
                <Row label="Discount">
                  <span className="tabular text-success">−{formatCurrency(e.order.discount)}</span>
                  {e.order.discountLabel ? (
                    <span className="block text-xs font-normal text-muted-foreground">
                      {e.order.discountLabel}
                    </span>
                  ) : null}
                </Row>
              ) : null}
              <Row label="Total">
                <span className="tabular font-semibold">{formatCurrency(e.order.total)}</span>
              </Row>
            </dl>
          </Section>
        ) : (
          <Section title="Order">
            <p className="text-sm text-muted-foreground">
              TST enrolled you directly — there's no order for this enrollment.
            </p>
          </Section>
        )}

        {e.payment && pay ? (
          <Section title="Payment">
            <dl>
              <Row label="Status">
                <ToneBadge tone={pay.tone} label={pay.label} />
              </Row>
              {e.payment.method ? <Row label="Method">{e.payment.method}</Row> : null}
              {e.payment.reference ? (
                <Row label="Reference">
                  <span className="tabular text-xs">{e.payment.reference}</span>
                </Row>
              ) : null}
              {e.payment.paidAt ? <Row label="Paid">{dateTime(e.payment.paidAt)}</Row> : null}
              {e.payment.refundedAt ? (
                <Row label="Refunded">{dateTime(e.payment.refundedAt)}</Row>
              ) : null}
            </dl>
          </Section>
        ) : null}

        <Section title="Activity">
          <ol className="relative space-y-4 before:absolute before:bottom-1.5 before:left-[5px] before:top-1.5 before:w-px before:bg-border">
            {e.activity.map((t) => {
              const upcoming = future(t.at);
              return (
                <li key={t.id} className="relative flex gap-3">
                  <span
                    className={cn(
                      "relative mt-1.5 size-[11px] shrink-0 rounded-full border-2 border-card",
                      upcoming ? "bg-muted ring-1 ring-border" : DOT[t.tone],
                    )}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className={cn("text-sm font-medium", upcoming && "text-muted-foreground")}>
                      {t.title}
                      {upcoming ? (
                        <span className="ml-1.5 text-[11px] font-normal">· upcoming</span>
                      ) : null}
                    </p>
                    {t.detail ? <p className="text-xs text-muted-foreground">{t.detail}</p> : null}
                    <p className="mt-0.5 text-[11px] text-subtle-foreground">{dateTime(t.at)}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </Section>
      </div>
    </>
  );
}

export function StudentEnrollmentDrawer({
  id,
  enrollments,
  onClose,
}: {
  id: string | null;
  /** Undefined while loading. */
  enrollments: StudentEnrollment[] | undefined;
  onClose: () => void;
}) {
  const e = enrollments?.find((x) => x.id === id);
  return (
    <Sheet open={Boolean(id)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-card p-0 sm:max-w-lg">
        {!enrollments ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading enrollment</SheetTitle>
            <Skeleton className="h-10 w-56" />
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-72" />
          </div>
        ) : !e ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Enrollment not found</SheetTitle>
            <EmptyState
              title="Enrollment not found"
              description="Check the enrollment ID and try again."
            />
          </div>
        ) : (
          <Body e={e} />
        )}
      </SheetContent>
    </Sheet>
  );
}
