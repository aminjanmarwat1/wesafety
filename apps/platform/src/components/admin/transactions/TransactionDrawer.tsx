import { useState, type ReactNode } from "react";
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  SearchX,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { useTransaction } from "@/hooks/useTransactions";
import { cn } from "@/lib/utils";
import type { LedgerRef } from "@/api/transactions";
import { DirectionBadge, LedgerStatusCell, RefLink, RoleTag, TypeIcon } from "./TransactionBits";
import { TYPE_META, dateTime, formatLedgerAmount, userRef } from "./transactionMeta";

const RELATED_LABEL: Record<LedgerRef["kind"], string> = {
  order: "Order",
  commission: "Commission",
  payout: "Payout",
  referral: "Referral",
  redemption: "Redemption",
  enrollment: "Enrollment",
  wallet: "Wallet",
  student: "Student",
  affiliate: "Affiliate",
  sales_agent: "Sales agent",
  none: "Record",
};

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
      {children}
    </h3>
  );
}

/** Opens from the ledger; prev/next step through the rows on the current page. */
export function TransactionDrawer({
  id,
  onClose,
  onStep,
  position,
}: {
  id: string | null;
  onClose: () => void;
  onStep: (dir: -1 | 1) => void;
  position: { index: number; total: number } | null;
}) {
  const query = useTransaction(id);
  const [copied, setCopied] = useState(false);
  const t = query.data;

  async function copyId(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success("Transaction ID copied");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy to the clipboard.");
    }
  }

  const muted = t && (t.status === "reversed" || t.status === "cancelled" || t.status === "failed");

  return (
    <Sheet open={id !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex h-full w-full flex-col gap-0 border-l border-border bg-background p-0 sm:max-w-md">
        <SheetDescription className="sr-only">Transaction details</SheetDescription>
        {query.loading && !query.notFound ? (
          <div className="space-y-4 p-6" aria-busy="true">
            <SheetTitle className="sr-only">Loading transaction</SheetTitle>
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-10 w-56" />
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : query.error ? (
          <div className="p-6">
            <SheetTitle className="sr-only">Couldn't load the transaction</SheetTitle>
            <ErrorState onRetry={query.refetch} />
          </div>
        ) : !t ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
            <SearchX className="size-6 text-muted-foreground" />
            <SheetTitle className="text-base">Transaction not found</SheetTitle>
            <p className="text-sm text-muted-foreground">There's no transaction with ID {id}.</p>
          </div>
        ) : (
          <>
            <div className="border-b border-border bg-surface/60 p-6 pr-12">
              <div className="flex items-start gap-3">
                <TypeIcon type={t.type} size="lg" />
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => void copyId(t.id)}
                    className="inline-flex items-center gap-1.5 rounded-sm font-mono text-xs font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                    aria-label={`Copy transaction ID ${t.id}`}
                  >
                    {t.id}
                    {copied ? (
                      <Check className="size-3 text-success" />
                    ) : (
                      <Copy className="size-3" />
                    )}
                  </button>
                  <SheetTitle className="mt-0.5 text-base font-semibold">
                    {TYPE_META[t.type].label}
                  </SheetTitle>
                  <p className="text-xs text-muted-foreground">{TYPE_META[t.type].hint}</p>
                </div>
              </div>
              <p
                className={cn(
                  "tabular mt-4 text-3xl font-semibold tracking-tight",
                  muted
                    ? "text-muted-foreground line-through"
                    : t.direction === "credit"
                      ? "text-success"
                      : "text-foreground",
                )}
              >
                {formatLedgerAmount(t.amount, t.unit, t.direction)}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">{t.description}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <LedgerStatusCell status={t.status} sourceLabel={t.sourceStatusLabel} />
                <DirectionBadge direction={t.direction} />
                <span className="text-xs text-muted-foreground">{dateTime(t.at)}</span>
              </div>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto p-6 scrollbar-slim">
              {t.note ? (
                <p
                  role="note"
                  className="flex gap-2 rounded-lg border border-border bg-surface/60 p-3 text-sm"
                >
                  <AlertCircle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  {t.note}
                </p>
              ) : null}

              <section>
                <SectionTitle>User</SectionTitle>
                <div className="rounded-lg border border-border p-3.5">
                  <RefLink refValue={userRef(t.user)} className="font-medium" />
                  <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    <RoleTag role={t.user.role} />
                    <span className="font-mono">{t.user.id}</span>
                  </p>
                  {t.user.email ? (
                    <p className="mt-1 truncate text-xs text-muted-foreground">{t.user.email}</p>
                  ) : null}
                </div>
              </section>

              <Separator />

              <section>
                <SectionTitle>Details</SectionTitle>
                <dl className="space-y-2.5 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-muted-foreground">Reference</dt>
                    <dd className="text-right">
                      <RefLink refValue={t.reference} className="font-mono text-xs font-semibold" />
                    </dd>
                  </div>
                  {t.fields.map((f) => (
                    <div key={f.label} className="flex items-start justify-between gap-3">
                      <dt className="shrink-0 text-muted-foreground">{f.label}</dt>
                      <dd
                        className={cn(
                          "min-w-0 break-words text-right font-medium",
                          f.mono && "font-mono text-xs",
                        )}
                      >
                        {f.value}
                      </dd>
                    </div>
                  ))}
                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-muted-foreground">Source record</dt>
                    <dd className="font-mono text-xs text-muted-foreground">{t.sourceId}</dd>
                  </div>
                </dl>
              </section>

              {t.events.length ? (
                <>
                  <Separator />
                  <section>
                    <SectionTitle>Timeline</SectionTitle>
                    <ol className="space-y-3">
                      {t.events.map((e, i) => (
                        <li key={`${e.at}-${i}`} className="relative flex gap-3">
                          {i < t.events.length - 1 ? (
                            <span
                              aria-hidden="true"
                              className="absolute left-[5px] top-4 h-full w-px bg-border"
                            />
                          ) : null}
                          <span className="relative mt-1.5 size-[11px] shrink-0 rounded-full border-2 border-primary bg-card" />
                          <div className="min-w-0">
                            <p className="text-sm">{e.text}</p>
                            <p className="text-xs text-muted-foreground">
                              {e.actor} · {dateTime(e.at)}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </section>
                </>
              ) : null}

              <Separator />

              <section>
                <SectionTitle>Related records</SectionTitle>
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {t.related.map((r) => (
                    <li
                      key={`${r.kind}-${r.id}`}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                    >
                      <span className="text-muted-foreground">{RELATED_LABEL[r.kind]}</span>
                      <RefLink
                        refValue={r}
                        className="inline-flex min-w-0 items-center gap-1 truncate font-medium"
                      >
                        <span className="truncate">{r.label}</span>
                        <ExternalLink className="size-3 shrink-0" />
                      </RefLink>
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            <div className="flex items-center gap-2 border-t border-border bg-surface/60 p-4">
              <Button
                variant="outline"
                size="icon"
                className="size-9"
                aria-label="Previous transaction"
                disabled={!position || position.index <= 0}
                onClick={() => onStep(-1)}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="size-9"
                aria-label="Next transaction"
                disabled={!position || position.index >= position.total - 1}
                onClick={() => onStep(1)}
              >
                <ChevronRight className="size-4" />
              </Button>
              {position ? (
                <span className="text-xs text-muted-foreground">
                  {position.index + 1} of {position.total} on this page
                </span>
              ) : null}
              <Button variant="outline" size="sm" className="ml-auto" onClick={onClose}>
                Close
              </Button>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
