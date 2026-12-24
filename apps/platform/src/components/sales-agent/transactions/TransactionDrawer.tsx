import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, ExternalLink, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import type { PartnerTxn } from "@/api/transactions";
import { usePartnerTransaction } from "@/hooks/useTransactions";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { LEDGER_STATUS, LEDGER_TYPE, signedPkr, timestamp } from "./ledgerMeta";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium">{children}</dd>
    </div>
  );
}

/** Where the reference leads: the order, the payout, or the commission. */
function RelatedLink({ t }: { t: PartnerTxn }) {
  if (!t.reference) return null;
  if (t.type === "commission" && t.commissionId)
    return (
      <Button asChild size="sm" variant="outline" className="h-8">
        <Link to="/sales-agent/commissions" search={{ commission: t.commissionId }}>
          <ExternalLink className="size-3.5" />
          View commission
        </Link>
      </Button>
    );
  if (t.reference.startsWith("ORD-"))
    return (
      <Button asChild size="sm" variant="outline" className="h-8">
        <Link to="/sales-agent/orders" search={{ order: t.reference, date: "all" }}>
          <ExternalLink className="size-3.5" />
          View order
        </Link>
      </Button>
    );
  if (t.refKind === "payout" && t.reference.startsWith("PAY-"))
    return (
      <Button asChild size="sm" variant="outline" className="h-8">
        <Link to="/sales-agent/payouts" search={{ payout: t.reference }}>
          <ExternalLink className="size-3.5" />
          View payout
        </Link>
      </Button>
    );
  return null;
}

function Body({ t }: { t: PartnerTxn }) {
  const type = LEDGER_TYPE[t.type];
  const st = LEDGER_STATUS[t.status];
  const Icon = type.icon;
  const credit = t.amount > 0;
  const affects = t.balance !== null;
  return (
    <>
      <div className="border-b border-border px-6 py-5 pr-12">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className={cn(
                "grid size-10 shrink-0 place-items-center rounded-xl",
                credit ? "bg-primary-soft text-primary" : "bg-muted text-muted-foreground",
              )}
            >
              <Icon className="size-4" />
            </span>
            <div className="min-w-0">
              <SheetTitle className="font-mono text-base">{t.id}</SheetTitle>
              <SheetDescription>{type.label}</SheetDescription>
            </div>
          </div>
          <ToneBadge tone={st.tone} label={st.label} />
        </div>
        <p
          className={cn(
            "tabular mt-4 text-2xl font-semibold",
            !affects ? "text-muted-foreground" : credit ? "text-success" : "text-foreground",
            t.status === "rejected" && "line-through",
          )}
        >
          {signedPkr(t.amount)}
        </p>
        <p className="text-xs text-muted-foreground">{t.description}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <RelatedLink t={t} />
        </div>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
        <section
          aria-label="Balance change"
          className="rounded-xl border border-border bg-surface/40 p-4"
        >
          {affects ? (
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  Previous balance
                </p>
                <p className="tabular text-base font-semibold">
                  {formatCurrency(t.previousBalance ?? 0)}
                </p>
              </div>
              <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div className="text-right">
                <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  New balance
                </p>
                <p className="tabular text-base font-semibold">{formatCurrency(t.balance ?? 0)}</p>
              </div>
            </div>
          ) : (
            <p className="flex gap-2 text-xs text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              {t.status === "pending"
                ? "Not credited yet — this commission reaches your balance when its 7-day pending period ends."
                : t.status === "rejected"
                  ? "This payout was rejected, so nothing was taken from your balance."
                  : "This didn't change your balance: the commission was reversed while it was still pending."}
            </p>
          )}
        </section>

        <section aria-labelledby="txn-details">
          <h3
            id="txn-details"
            className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground"
          >
            Details
          </h3>
          <dl className="mt-1 divide-y divide-border">
            <Row label="Transaction ID">
              <span className="font-mono text-xs">{t.id}</span>
            </Row>
            <Row label="Type">{type.label}</Row>
            <Row label="Reference">
              {t.reference ? <span className="font-mono text-xs">{t.reference}</span> : "—"}
            </Row>
            <Row label="Amount">
              <span className={cn("tabular", credit && affects && "text-success")}>
                {signedPkr(t.amount)}
              </span>
            </Row>
            <Row label="Previous Balance">
              {t.previousBalance === null ? (
                <span className="font-normal text-muted-foreground">No change</span>
              ) : (
                <span className="tabular">{formatCurrency(t.previousBalance)}</span>
              )}
            </Row>
            <Row label="New Balance">
              {t.balance === null ? (
                <span className="font-normal text-muted-foreground">No change</span>
              ) : (
                <span className="tabular">{formatCurrency(t.balance)}</span>
              )}
            </Row>
            <Row label="Status">
              <ToneBadge tone={st.tone} label={st.label} />
            </Row>
            <Row label="Description">
              <span className="block max-w-[260px] text-left font-normal sm:text-right">
                {t.description}
                {t.detail ? (
                  <span className="mt-0.5 block text-xs text-muted-foreground">{t.detail}</span>
                ) : null}
              </span>
            </Row>
            <Row label="Timestamp">{timestamp(t.date)}</Row>
          </dl>
        </section>
      </div>
    </>
  );
}

export function TransactionDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = usePartnerTransaction(id);
  return (
    <Sheet open={Boolean(id)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-card p-0 sm:max-w-md">
        {q.error ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Transaction</SheetTitle>
            <ErrorState onRetry={q.refetch} />
          </div>
        ) : q.loading ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading transaction</SheetTitle>
            <Skeleton className="h-10 w-48" />
            <Skeleton className="h-8 w-32" />
            <Skeleton className="h-20" />
            <Skeleton className="h-72" />
          </div>
        ) : !q.data ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Transaction not found</SheetTitle>
            <EmptyState
              title="Transaction not found"
              description="Check the transaction ID and try again."
            />
          </div>
        ) : (
          <Body t={q.data} />
        )}
      </SheetContent>
    </Sheet>
  );
}
