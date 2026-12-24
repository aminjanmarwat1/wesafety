import { Link } from "@tanstack/react-router";
import { ArrowLeft, CreditCard, Info, Lock, ShieldCheck, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { usePayoutOptions } from "@/hooks/usePayouts";
import { money } from "../wallets/walletMeta";
import { MethodIcon } from "./PayoutBits";
import { PAYOUT_STATUS_META } from "./payoutMeta";

/**
 * Payout configuration as the API enforces it (MIN_PAYOUT_AMOUNT / MAX_PAYOUT_AMOUNT and the
 * payout methods affiliates can choose). Read-only: changing it is a server configuration change.
 */
export function PayoutSettingsPage() {
  const query = usePayoutOptions();
  const o = query.data;
  return (
    <PageContainer>
      <PageHeader
        title="Payout settings"
        description="Limits, payment methods and the review workflow every payout follows."
        actions={
          <Button asChild variant="outline" size="sm" className="h-9">
            <Link to="/admin/payouts">
              <ArrowLeft className="size-4" />
              All payouts
            </Link>
          </Button>
        }
      />
      {query.error ? (
        <div className="rounded-xl border border-border bg-card py-10 shadow-card">
          <ErrorState
            {...(query.forbidden ? { title: "You don't have access to payouts" } : {})}
            onRetry={query.forbidden ? undefined : query.refetch}
          />
        </div>
      ) : query.loading || !o ? (
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-40 rounded-xl" />
          <Skeleton className="h-60 rounded-xl" />
        </div>
      ) : (
        <div className="space-y-5">
          <section
            aria-labelledby="limits-title"
            className="rounded-xl border border-border bg-card p-5 shadow-card"
          >
            <div className="mb-4 flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                <Lock className="size-4" />
              </span>
              <div>
                <h2 id="limits-title" className="text-sm font-semibold">
                  Payout limits
                </h2>
                <p className="text-xs text-muted-foreground">
                  Set in the server configuration — enforced on every request.
                </p>
              </div>
            </div>
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-border bg-surface/50 p-3">
                <dt className="text-xs text-muted-foreground">Minimum payout</dt>
                <dd className="tabular mt-0.5 text-base font-semibold">{money(o.minimum)}</dd>
                <dd className="mt-1 text-xs text-muted-foreground">
                  An affiliate needs at least this much available.
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-surface/50 p-3">
                <dt className="text-xs text-muted-foreground">Maximum single payout</dt>
                <dd className="tabular mt-0.5 text-base font-semibold">{money(o.maximum)}</dd>
                <dd className="mt-1 text-xs text-muted-foreground">
                  Larger amounts are split into several requests.
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-surface/50 p-3">
                <dt className="text-xs text-muted-foreground">Currency</dt>
                <dd className="tabular mt-0.5 text-base font-semibold">{o.currency}</dd>
                <dd className="mt-1 text-xs text-muted-foreground">
                  Every wallet and payout is in this currency.
                </dd>
              </div>
            </dl>
          </section>

          <section
            aria-labelledby="methods-title"
            className="rounded-xl border border-border bg-card p-5 shadow-card"
          >
            <div className="mb-4 flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
                <CreditCard className="size-4" />
              </span>
              <div>
                <h2 id="methods-title" className="text-sm font-semibold">
                  Payment methods
                </h2>
                <p className="text-xs text-muted-foreground">
                  Affiliates choose one in their payout details.
                </p>
              </div>
            </div>
            <ul className="divide-y divide-border rounded-lg border border-border">
              {o.methods.map((m) => (
                <li key={m.key} className="flex items-center justify-between gap-3 p-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <MethodIcon method={m.key} />
                    <span className="text-sm font-medium">{m.label}</span>
                  </div>
                  <span className="text-xs text-muted-foreground">{m.processingTime}</span>
                </li>
              ))}
            </ul>
          </section>

          <section
            aria-labelledby="workflow-title"
            className="rounded-xl border border-border bg-card p-5 shadow-card"
          >
            <div className="mb-4 flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
                <Workflow className="size-4" />
              </span>
              <div>
                <h2 id="workflow-title" className="text-sm font-semibold">
                  Review workflow
                </h2>
                <p className="text-xs text-muted-foreground">
                  The requested amount is reserved in the wallet until the payout is paid or
                  returned.
                </p>
              </div>
            </div>
            <ol className="flex flex-wrap items-center gap-2 text-xs">
              {(["pending", "under_review", "approved", "processing", "paid"] as const).map(
                (s, i) => (
                  <li key={s} className="flex items-center gap-2">
                    {i > 0 ? <span className="text-muted-foreground">→</span> : null}
                    <span className="rounded-full bg-muted px-2.5 py-1 font-medium">
                      {PAYOUT_STATUS_META[s].label}
                    </span>
                  </li>
                ),
              )}
            </ol>
            <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              Rejected (from pending or under review), cancelled (up to approved) and failed (while
              processing) payouts return the amount to the affiliate's available balance. A paid
              payout needs the bank or wallet transaction reference and is counted once.
            </p>
            {o.can ? (
              <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
                Your access:{" "}
                {[
                  o.can.review && "start reviews",
                  o.can.approve && "approve / reject",
                  o.can.process && "send and mark paid / failed",
                  o.can.cancel && "cancel",
                  o.can.create && "create payouts",
                ]
                  .filter(Boolean)
                  .join(", ") || "view only"}
                .
              </p>
            ) : null}
          </section>
        </div>
      )}
    </PageContainer>
  );
}
