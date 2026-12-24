import type { ReactNode } from "react";
import { AlertCircle, CircleCheck, CircleDashed, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import type { PayoutDetail } from "@/api/payouts";
import { useMyPayout } from "@/hooks/usePayouts";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { dateTime } from "../commissions/commissionMeta";
import { PAYOUT_STATUS } from "./payoutMeta";

const money = (n: number) =>
  formatCurrency(n, { decimals: Math.round(Math.abs(n) * 100) % 100 !== 0 });

const LEDGER_LABEL = {
  reserve: "Reserved from your available balance",
  paid: "Paid to your account",
  reversal: "Returned to your available balance",
} as const;

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium">{children}</dd>
    </div>
  );
}

function Body({ d, onCancel }: { d: PayoutDetail; onCancel: (() => void) | undefined }) {
  const p = d.payout;
  const s = PAYOUT_STATUS[p.status];
  const closed = p.status === "rejected" || p.status === "cancelled" || p.status === "failed";
  return (
    <>
      <div className="border-b border-border px-6 py-5 pr-12">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <SheetTitle className="font-mono text-base">{p.id}</SheetTitle>
            <SheetDescription>
              {p.source === "staff" ? "Created by TST" : "Your request"} · {p.methodLabel}
            </SheetDescription>
          </div>
          <ToneBadge tone={s.tone} label={s.label} />
        </div>
        <p
          className={cn(
            "tabular mt-3 text-2xl font-semibold",
            closed && "text-muted-foreground line-through",
          )}
        >
          {money(p.amount)}
        </p>
        <p className="text-xs text-muted-foreground">{s.description}</p>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
        {closed && p.reason ? (
          <p className="rounded-lg border border-destructive/30 bg-destructive-soft px-3 py-2 text-sm">
            {p.reason}
          </p>
        ) : null}

        <section aria-labelledby="payout-details-title">
          <h3
            id="payout-details-title"
            className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
          >
            Details
          </h3>
          <dl className="mt-1 divide-y divide-border">
            <Row label="Payout ID">
              <span className="font-mono">{p.id}</span>
            </Row>
            <Row label="Amount">{money(p.amount)}</Row>
            <Row label="Payment Method">
              {d.payment.methodLabel}
              {d.payment.bank ? ` · ${d.payment.bank}` : ""}
              <span className="block font-mono text-[11px] font-normal text-muted-foreground">
                {d.payment.accountTitle ? `${d.payment.accountTitle} · ` : ""}
                {d.payment.account}
              </span>
            </Row>
            <Row label="Requested">{dateTime(p.requestedAt ?? "")}</Row>
            {d.atRequest ? (
              <Row label="Available before → after">
                <span className="tabular">
                  {money(d.atRequest.availableBefore)} → {money(d.atRequest.availableAfter)}
                </span>
              </Row>
            ) : null}
            <Row label="Paid">
              {p.paidAt ? (
                dateTime(p.paidAt)
              ) : (
                <span className="text-muted-foreground">
                  {closed ? "—" : `Not yet · usually ${d.payment.processingTime.toLowerCase()}`}
                </span>
              )}
            </Row>
            {p.reference ? (
              <Row label="Transfer reference">
                <span className="font-mono">{p.reference}</span>
              </Row>
            ) : null}
            {p.notes ? <Row label="Your note">{p.notes}</Row> : null}
          </dl>
        </section>

        <section aria-labelledby="payout-timeline-title">
          <h3
            id="payout-timeline-title"
            className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
          >
            Timeline
          </h3>
          <ol className="relative mt-3 space-y-4 before:absolute before:bottom-2 before:left-[13px] before:top-2 before:w-px before:bg-border">
            {d.timeline.map((e, i) => {
              const bad = e.key === "rejected" || e.key === "cancelled" || e.key === "failed";
              const Icon = e.upcoming
                ? CircleDashed
                : bad
                  ? AlertCircle
                  : e.key === "paid"
                    ? CircleCheck
                    : Send;
              return (
                <li key={`${e.key}-${i}`} className="relative flex gap-3">
                  <span
                    className={cn(
                      "z-10 grid size-7 shrink-0 place-items-center rounded-full ring-4 ring-background",
                      e.upcoming
                        ? "border border-dashed border-border bg-background text-muted-foreground"
                        : bad
                          ? "bg-destructive-soft text-destructive"
                          : e.key === "paid"
                            ? "bg-success-soft text-success"
                            : "bg-info-soft text-info",
                    )}
                  >
                    <Icon className="size-3.5" />
                  </span>
                  <div className={cn("min-w-0 pt-0.5", e.upcoming && "opacity-70")}>
                    <p className="text-sm font-medium">{e.label}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {e.at ? dateTime(e.at) : "Up next"}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        {d.ledger.length ? (
          <section aria-labelledby="payout-ledger-title">
            <h3
              id="payout-ledger-title"
              className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            >
              Balance movements
            </h3>
            <ul className="mt-1 divide-y divide-border text-sm">
              {d.ledger.map((x) => (
                <li key={x.id} className="flex items-start justify-between gap-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block font-medium">{LEDGER_LABEL[x.type]}</span>
                    <span className="block text-[11px] text-muted-foreground">
                      {dateTime(x.at ?? "")}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "tabular shrink-0 font-semibold",
                      x.type === "reversal" && "text-success",
                    )}
                  >
                    {x.type === "reversal" ? "+" : x.type === "reserve" ? "−" : ""}
                    {money(x.amount)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      {onCancel && d.canCancel ? (
        <div className="border-t border-border px-6 py-4">
          <Button variant="outline" className="w-full text-destructive" onClick={onCancel}>
            Cancel request
          </Button>
        </div>
      ) : null}
    </>
  );
}

export function PayoutDrawer({
  id,
  onClose,
  onCancel,
}: {
  id: string | null;
  onClose: () => void;
  onCancel?: ((id: string) => void) | undefined;
}) {
  const q = useMyPayout(id);
  return (
    <Sheet open={Boolean(id)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-background p-0 sm:max-w-md">
        {q.notFound ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Payout not found</SheetTitle>
            <EmptyState title="Payout not found" description="Check the payout ID and try again." />
          </div>
        ) : q.error ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Payout</SheetTitle>
            <ErrorState onRetry={q.refetch} />
          </div>
        ) : q.loading || !q.data ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading payout</SheetTitle>
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-8 w-32" />
            <Skeleton className="h-56" />
            <Skeleton className="h-48" />
          </div>
        ) : (
          <Body d={q.data} onCancel={onCancel ? () => onCancel(q.data!.payout.id) : undefined} />
        )}
      </SheetContent>
    </Sheet>
  );
}
