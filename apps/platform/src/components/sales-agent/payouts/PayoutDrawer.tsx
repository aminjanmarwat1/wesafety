import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Loader2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { useSalesPayout } from "@/hooks/useSalesAgentPortal";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PayoutDetail } from "@/api/sales";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { orderDateTime } from "../orders/orderMeta";
import { PAYOUT_STATUS } from "./payoutMeta";

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = `po-${title.toLowerCase().replace(/\W+/g, "-")}`;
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

const TONE_DOT = {
  default: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
} as const;

function Body({
  d,
  cancelling,
  onCancel,
}: {
  d: PayoutDetail;
  cancelling: boolean;
  onCancel: () => void;
}) {
  const r = d.row;
  const st = PAYOUT_STATUS[r.status];
  return (
    <>
      <div className="border-b border-border px-6 py-5 pr-12">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <SheetTitle className="font-mono text-base">{r.id}</SheetTitle>
            <SheetDescription>
              {r.methodLabel} · {r.methodDetail}
            </SheetDescription>
          </div>
          <ToneBadge tone={st.tone} label={st.label} />
        </div>
        <p
          className={cn(
            "tabular mt-4 text-2xl font-semibold tracking-[-0.01em]",
            r.status === "rejected" && "text-muted-foreground line-through",
          )}
        >
          {formatCurrency(r.amount)}
        </p>
        <p className="text-xs text-muted-foreground">
          {r.status === "completed"
            ? `Paid ${r.processedAt ? orderDateTime(r.processedAt) : ""}`
            : r.status === "rejected"
              ? "Rejected — nothing was deducted from your wallet"
              : `${r.status === "pending" ? "Under review" : "Being sent"} · ${r.eta}`}
        </p>
        {r.status === "pending" ? (
          <Button
            size="sm"
            variant="outline"
            className="mt-4 h-8 text-destructive hover:bg-destructive/5 hover:text-destructive"
            disabled={cancelling}
            onClick={onCancel}
          >
            {cancelling ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <XCircle className="size-3.5" />
            )}
            Cancel request
          </Button>
        ) : null}
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
        <Section title="Details">
          <dl>
            <Row label="Amount">
              <span className="tabular">{formatCurrency(r.amount)}</span>
            </Row>
            <Row label="Method">
              {r.methodLabel}
              <span className="block text-xs font-normal text-muted-foreground">
                {r.methodDetail}
              </span>
            </Row>
            <Row label="Status">
              <ToneBadge tone={st.tone} label={st.label} />
            </Row>
            <Row label="Request date">{orderDateTime(r.requestedAt)}</Row>
            <Row label="Processing date">
              {r.processedAt ? (
                orderDateTime(r.processedAt)
              ) : (
                <span className="font-normal text-muted-foreground">
                  Expected {r.eta.toLowerCase()}
                </span>
              )}
            </Row>
            {r.reference ? (
              <Row label="Reference">
                <span className="font-mono text-xs">{r.reference}</span>
              </Row>
            ) : null}
            {r.note ? <Row label="Your note">{r.note}</Row> : null}
            {r.reason ? (
              <Row label="Reason">
                <span className="block max-w-[260px] text-left text-xs font-normal text-destructive sm:text-right">
                  {r.reason}
                </span>
              </Row>
            ) : null}
          </dl>
        </Section>

        {r.status === "completed" ? (
          <Section title="What it paid out">
            <dl>
              <Row label="Commissions">
                {d.commissions.count} · {formatCurrency(d.commissions.amount)}
              </Row>
              {d.charges ? (
                <Row label="Bank charge">
                  <span className="tabular text-muted-foreground">
                    − {formatCurrency(d.charges)}
                  </span>
                </Row>
              ) : null}
            </dl>
            <p className="mt-1 text-xs text-muted-foreground">
              Payouts pay out your oldest credited commissions first; the rest came from rewards and
              earlier balance.{" "}
              <Link
                to="/sales-agent/commissions"
                search={{ status: "paid" }}
                className="text-primary hover:underline"
              >
                See paid commissions
              </Link>
            </p>
          </Section>
        ) : null}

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
                  <p className="mt-0.5 text-[11px] text-subtle-foreground">
                    {t.upcoming ? "Next" : orderDateTime(t.at)}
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

export function PayoutDrawer({
  id,
  cancelling,
  onCancel,
  onClose,
}: {
  id: string | null;
  cancelling: boolean;
  onCancel: (id: string) => void;
  onClose: () => void;
}) {
  const q = useSalesPayout(id);
  return (
    <Sheet open={Boolean(id)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-card p-0 sm:max-w-md">
        {q.error ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Payout</SheetTitle>
            <ErrorState onRetry={q.refetch} />
          </div>
        ) : q.loading ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading payout</SheetTitle>
            <Skeleton className="h-8 w-40" />
            <Skeleton className="h-10 w-48" />
            <Skeleton className="h-72" />
          </div>
        ) : !q.data ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Payout not found</SheetTitle>
            <EmptyState title="Payout not found" description="It may have been cancelled." />
          </div>
        ) : (
          <Body d={q.data} cancelling={cancelling} onCancel={() => onCancel(q.data!.row.id)} />
        )}
      </SheetContent>
    </Sheet>
  );
}
