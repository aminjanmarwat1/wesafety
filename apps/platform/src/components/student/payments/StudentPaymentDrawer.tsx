import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { AlertCircle, Clock, ReceiptText, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/common/states";
import { useTransaction } from "@/hooks/useTransactions";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { CourseCover } from "../dashboard/CourseCover";
import { dateTime, PAYMENT_RECORD_STATUS } from "../studentMeta";
import type { StudentPayment } from "./paymentMeta";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium">{children}</dd>
    </div>
  );
}

const NOTE = {
  failed: { icon: AlertCircle, box: "bg-destructive-soft/60", icon_: "text-destructive" },
  pending: { icon: Clock, box: "bg-warning-soft/70", icon_: "text-warning-foreground" },
  refunded: { icon: RotateCcw, box: "bg-muted", icon_: "text-muted-foreground" },
  paid: { icon: ReceiptText, box: "bg-muted", icon_: "text-muted-foreground" },
} as const;

function Body({ p }: { p: StudentPayment }) {
  const st = PAYMENT_RECORD_STATUS[p.status];
  const note = NOTE[p.status];
  // The server's own detail for this payment (learner scope: no staff names or notes).
  const d = useTransaction(p.id);
  return (
    <>
      <div className="border-b border-border px-6 py-5 pr-12">
        <div className="flex items-start gap-3">
          <CourseCover
            course={{ code: p.code, cover: p.cover, awardingBody: "", imageUrl: p.imageUrl }}
            size="xs"
            className="size-11 shrink-0 rounded-lg"
          />
          <div className="min-w-0 flex-1">
            <SheetTitle className="text-base leading-snug">
              {p.kind === "refund" ? "Refund" : "Payment"} <span className="font-mono">{p.id}</span>
            </SheetTitle>
            <SheetDescription className="text-xs">{p.course}</SheetDescription>
          </div>
          <ToneBadge tone={st.tone} label={st.label} />
        </div>
        <p
          className={cn(
            "tabular mt-4 text-2xl font-semibold tracking-[-0.02em]",
            p.status === "failed" && "text-muted-foreground line-through decoration-1",
          )}
        >
          {p.kind === "refund" ? "+" : ""}
          {formatCurrency(p.amount)}
        </p>
        {d.data?.note ? (
          <p className={cn("mt-4 flex gap-2.5 rounded-lg p-3 text-xs", note.box)}>
            <note.icon className={cn("mt-px size-4 shrink-0", note.icon_)} />
            {d.data.note}
          </p>
        ) : null}
        <div className="mt-5">
          <Button asChild size="sm" className="h-8">
            <Link to="/student/orders" search={{ order: p.orderId }}>
              <ReceiptText className="size-3.5" />
              View Order
            </Link>
          </Button>
        </div>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
        <section>
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            {p.kind === "refund" ? "Refund details" : "Payment details"}
          </h3>
          <dl>
            <Row label="Transaction ID">
              <span className="font-mono text-xs">{p.id}</span>
            </Row>
            <Row label="Order">
              <Link
                to="/student/orders"
                search={{ order: p.orderId }}
                className="font-mono text-xs text-primary hover:underline"
              >
                {p.orderId}
              </Link>
            </Row>
            <Row label="Status">
              <ToneBadge tone={st.tone} label={st.label} />
              {p.statusDetail && p.statusDetail !== st.label ? (
                <span className="block text-xs font-normal text-muted-foreground">
                  {p.statusDetail}
                </span>
              ) : null}
            </Row>
            <Row label="Date">{dateTime(p.at)}</Row>
            {d.loading ? (
              <div className="space-y-2 py-2" aria-busy="true">
                <Skeleton className="h-5 w-full" />
                <Skeleton className="h-5 w-full" />
              </div>
            ) : (
              (d.data?.fields ?? []).map((f) => (
                <Row key={f.label} label={f.label}>
                  <span className={cn(f.mono && "font-mono text-xs")}>{f.value}</span>
                </Row>
              ))
            )}
          </dl>
        </section>
        {d.data?.events.length ? (
          <section>
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              Timeline
            </h3>
            <ol className="space-y-3">
              {d.data.events.map((e, i) => (
                <li key={`${e.at}-${i}`} className="text-sm">
                  <p>{e.text}</p>
                  <p className="text-xs text-muted-foreground">{dateTime(e.at)}</p>
                </li>
              ))}
            </ol>
          </section>
        ) : null}
      </div>
    </>
  );
}

export function StudentPaymentDrawer({
  id,
  payments,
  onClose,
}: {
  id: string | null;
  /** Undefined while loading. */
  payments: StudentPayment[] | undefined;
  onClose: () => void;
}) {
  const p = payments?.find((x) => x.id === id);
  return (
    <Sheet open={Boolean(id)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-card p-0 sm:max-w-md">
        {!payments ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading payment</SheetTitle>
            <Skeleton className="h-10 w-56" />
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-72" />
          </div>
        ) : !p ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Payment not found</SheetTitle>
            <EmptyState
              title="Payment not found"
              description="Check the transaction ID and try again."
            />
          </div>
        ) : (
          <Body p={p} />
        )}
      </SheetContent>
    </Sheet>
  );
}
