import type { ReactNode } from "react";
import { ArrowRight, Info } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import type { PartnerTxnDetail as TransactionDetail } from "@/api/transactions";
import { usePartnerTransaction } from "@/hooks/useTransactions";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { dateTime } from "../commissions/commissionMeta";
import { TXN_ICON } from "../dashboard/txnIcons";
import { TXN_STATUS, TXN_TYPE } from "../dashboard/affiliateMeta";
import { RefLink } from "./transactionBits";
import { signedAmount } from "./transactionMeta";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium">{children}</dd>
    </div>
  );
}

function Body({ t }: { t: TransactionDetail }) {
  const s = TXN_STATUS[t.status];
  const Icon = TXN_ICON[t.type];
  const credit = t.amount > 0;
  const credited = t.newBalance !== null;
  return (
    <>
      <div className="border-b border-border px-6 py-5 pr-12">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className={cn(
                "grid size-10 shrink-0 place-items-center rounded-xl",
                credit ? "bg-success-soft text-success" : "bg-muted text-muted-foreground",
              )}
            >
              <Icon className="size-4" />
            </span>
            <div className="min-w-0">
              <SheetTitle className="font-mono text-base">{t.id}</SheetTitle>
              <SheetDescription>{TXN_TYPE[t.type]}</SheetDescription>
            </div>
          </div>
          <ToneBadge tone={s.tone} label={s.label} />
        </div>
        <p
          className={cn(
            "tabular mt-4 text-2xl font-semibold",
            credit ? "text-success" : "text-foreground",
            t.status === "rejected" && "text-muted-foreground line-through",
          )}
        >
          {signedAmount(t.amount)}
        </p>
        <p className="text-xs text-muted-foreground">{t.description}</p>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
        <section
          aria-label="Balance change"
          className="rounded-xl border border-border bg-surface/40 p-4"
        >
          {credited ? (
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
                <p className="tabular text-base font-semibold">
                  {formatCurrency(t.newBalance ?? 0)}
                </p>
              </div>
            </div>
          ) : null}
          <p
            className={cn(
              "flex gap-2 text-xs text-muted-foreground",
              credited && "mt-3 border-t border-border pt-3",
            )}
          >
            <Info className="mt-0.5 size-3.5 shrink-0" />
            {t.note}
          </p>
        </section>

        <section aria-labelledby="txn-details-title">
          <h3
            id="txn-details-title"
            className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
          >
            Details
          </h3>
          <dl className="mt-1 divide-y divide-border">
            <Row label="Transaction ID">
              <span className="font-mono">{t.id}</span>
            </Row>
            <Row label="Type">{TXN_TYPE[t.type]}</Row>
            <Row label="Reference">
              <RefLink value={t.ref} />
            </Row>
            <Row label="Amount">
              <span className={cn(credit && "text-success")}>{signedAmount(t.amount)}</span>
            </Row>
            <Row label="Previous Balance">
              {t.previousBalance === null ? (
                <span className="font-normal text-muted-foreground">Not credited yet</span>
              ) : (
                formatCurrency(t.previousBalance)
              )}
            </Row>
            <Row label="New Balance">
              {t.newBalance === null ? (
                <span className="font-normal text-muted-foreground">Not credited yet</span>
              ) : (
                formatCurrency(t.newBalance)
              )}
            </Row>
            <Row label="Status">
              <ToneBadge tone={s.tone} label={s.label} />
            </Row>
            <Row label="Date">{dateTime(t.date)}</Row>
            <Row label="Description">
              <span className="block max-w-[240px] text-left font-normal sm:text-right">
                {t.description}
              </span>
            </Row>
          </dl>
        </section>

        {t.context.length ? (
          <section aria-labelledby="txn-related-title">
            <h3
              id="txn-related-title"
              className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
            >
              Related
            </h3>
            <dl className="mt-1 divide-y divide-border">
              {t.context.map((c) => (
                <Row key={c.label} label={c.label}>
                  {c.value}
                </Row>
              ))}
            </dl>
          </section>
        ) : null}
      </div>
    </>
  );
}

export function TransactionDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = usePartnerTransaction(id);
  return (
    <Sheet open={Boolean(id)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-background p-0 sm:max-w-md">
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
            <Skeleton className="h-24" />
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
