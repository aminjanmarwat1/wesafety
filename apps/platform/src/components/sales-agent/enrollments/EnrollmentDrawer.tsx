import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { BookOpen, Check, GraduationCap, ReceiptText, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { useSalesEnrollment } from "@/hooks/useSalesAgentPortal";
import { formatCurrency, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { EnrollmentDetail } from "@/api/sales";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { PAYMENT } from "../customers/customerMeta";
import { METHOD_LABEL, orderDateTime } from "../orders/orderMeta";
import { EnrollmentProgress } from "./EnrollmentProgress";
import { STAGE, shortDay } from "./enrollmentMeta";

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

/** Enrolled → Paid → Batch booked → Started → Completed. */
function Milestones({ items }: { items: EnrollmentDetail["milestones"] }) {
  return (
    <ol className="mt-4 grid grid-cols-5 gap-1" aria-label="Enrollment milestones">
      {items.map((m, i) => (
        <li key={m.label} className="relative flex flex-col items-center text-center">
          {i > 0 ? (
            <span
              className={cn(
                "absolute right-1/2 top-[11px] h-0.5 w-full -translate-y-1/2",
                m.done ? "bg-primary" : "bg-border",
              )}
              aria-hidden="true"
            />
          ) : null}
          <span
            className={cn(
              "relative grid size-[22px] place-items-center rounded-full border-2",
              m.done
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-subtle-foreground",
            )}
          >
            {m.done ? (
              <Check className="size-3" strokeWidth={3} />
            ) : (
              <span className="size-1.5 rounded-full bg-current" />
            )}
          </span>
          <span
            className={cn(
              "mt-1.5 text-[10.5px] leading-tight",
              m.done ? "font-medium" : "text-muted-foreground",
            )}
          >
            {m.label}
            <span className="sr-only">{m.done ? " (done)" : " (not yet)"}</span>
          </span>
          {m.at ? (
            <span className="text-[10px] text-subtle-foreground">{shortDay(m.at).slice(0, 6)}</span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

const TONE_DOT = {
  default: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
} as const;

function Body({ d, onPlace }: { d: EnrollmentDetail; onPlace: () => void }) {
  const r = d.row;
  const o = d.order;
  const st = STAGE[r.stage];
  const pay = PAYMENT[o.payment];
  const outstanding = o.amount - o.paid;
  return (
    <>
      <div className="border-b border-border px-6 py-5 pr-12">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-semibold text-primary">
            {initials(r.student)}
          </span>
          <div className="min-w-0 flex-1">
            <SheetTitle className="truncate text-base">{r.course}</SheetTitle>
            <SheetDescription className="text-xs">
              {r.student} · <span className="font-mono">{r.id}</span>
            </SheetDescription>
          </div>
          <ToneBadge tone={st.tone} label={st.label} />
        </div>
        <div className="mt-5">
          <EnrollmentProgress row={r} size="lg" />
        </div>
        <Milestones items={d.milestones} />
        <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Enrollment actions">
          <Button asChild size="sm" variant="outline" className="h-8">
            <Link to="/sales-agent/customers/$id" params={{ id: r.customerId }}>
              <UserRound className="size-3.5" />
              View Student
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline" className="h-8">
            <Link to="/sales-agent/orders" search={{ order: o.id, date: "all" }}>
              <ReceiptText className="size-3.5" />
              View Order
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline" className="h-8">
            <Link
              to="/sales-agent/customers/$id"
              params={{ id: r.customerId }}
              search={{ tab: "courses" }}
            >
              <BookOpen className="size-3.5" />
              View Course
            </Link>
          </Button>
          {r.stage === "pending" && o.payment !== "pending" ? (
            <Button size="sm" className="h-8" onClick={onPlace}>
              <GraduationCap className="size-3.5" />
              Propose start date
            </Button>
          ) : null}
        </div>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
        <Section title="Student">
          <dl>
            <Row label="Name">{d.student.name}</Row>
            <Row label="Customer ID">
              <span className="font-mono text-xs">{r.customerId}</span>
            </Row>
            <Row label="Phone">
              <span className="tabular">{d.student.phone}</span>
            </Row>
            <Row label="Email">
              {d.student.email ?? (
                <span className="font-normal text-muted-foreground">Not provided</span>
              )}
            </Row>
          </dl>
        </Section>

        <Section title="Course">
          <dl>
            <Row label="Course">{r.course}</Row>
            <Row label="Length">
              {r.days} day{r.days === 1 ? "" : "s"}
            </Row>
            <Row label="Proposed start">
              {r.startsAt ? (
                <>
                  {shortDay(r.startsAt)}
                  {r.endsAt && shortDay(r.endsAt) !== shortDay(r.startsAt)
                    ? ` – ${shortDay(r.endsAt)}`
                    : ""}
                  <span className="block text-xs font-normal text-muted-foreground">
                    Requested dates; LMS schedule not verified
                  </span>
                </>
              ) : (
                <span className="font-normal text-warning">Not booked yet</span>
              )}
            </Row>
          </dl>
        </Section>

        <Section title="Order">
          <dl>
            <Row label="Order">
              <Link
                to="/sales-agent/orders"
                search={{ order: o.id, date: "all" }}
                className="font-mono text-xs text-primary hover:underline"
              >
                {o.id}
              </Link>
            </Row>
            <Row label="Amount">
              <span className="tabular">{formatCurrency(o.amount)}</span>
            </Row>
            <Row label="Enrollment date">{orderDateTime(r.enrolledAt)}</Row>
          </dl>
        </Section>

        <Section title="Payment">
          <dl>
            <Row label="Status">
              <ToneBadge tone={pay.tone} label={pay.label} />
            </Row>
            <Row label="Method">{METHOD_LABEL[o.method]}</Row>
            <Row label="Received">
              <span className="tabular">{formatCurrency(o.paid)}</span>
            </Row>
            {outstanding > 0 ? (
              <Row label="Outstanding">
                <span className="tabular text-warning">{formatCurrency(outstanding)}</span>
              </Row>
            ) : null}
          </dl>
        </Section>

        <Section title="Status">
          <dl>
            <Row label="Status">
              <ToneBadge tone={st.tone} label={st.label} />
            </Row>
            <Row label="Learning progress">Unavailable until verified by the LMS</Row>
            {r.stage === "completed" ? (
              <Row label="Certificate">Not verified by the LMS</Row>
            ) : null}
          </dl>
        </Section>

        <Section title="Activity">
          <ol className="relative space-y-4 before:absolute before:bottom-1.5 before:left-[5px] before:top-1.5 before:w-px before:bg-border">
            {d.activity.map((t) => (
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
                    {t.upcoming && (t.title.startsWith("Awaiting") || t.title.startsWith("Waiting"))
                      ? "Now"
                      : orderDateTime(t.at)}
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

export function EnrollmentDrawer({
  id,
  onClose,
  onPlace,
}: {
  id: string | null;
  onClose: () => void;
  onPlace: (d: EnrollmentDetail) => void;
}) {
  const q = useSalesEnrollment(id);
  return (
    <Sheet open={Boolean(id)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-card p-0 sm:max-w-lg">
        {q.error ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Enrollment</SheetTitle>
            <ErrorState onRetry={q.refetch} />
          </div>
        ) : q.loading ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading enrollment</SheetTitle>
            <Skeleton className="h-10 w-56" />
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-16" />
            <Skeleton className="h-72" />
          </div>
        ) : !q.data ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Enrollment not found</SheetTitle>
            <EmptyState
              title="Enrollment not found"
              description="Check the enrollment ID and try again."
            />
          </div>
        ) : (
          <Body d={q.data} onPlace={() => onPlace(q.data!)} />
        )}
      </SheetContent>
    </Sheet>
  );
}
