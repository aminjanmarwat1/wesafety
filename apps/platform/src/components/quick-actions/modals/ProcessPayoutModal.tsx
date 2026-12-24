import { Link } from "@tanstack/react-router";
import { ArrowUpRight, ExternalLink, Check, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PayoutStatusBadge } from "@/components/admin/payouts/PayoutBits";
import { usePayoutActions } from "@/components/admin/payouts/usePayoutActions";
import { usePayoutOptions, usePayouts } from "@/hooks/usePayouts";
import { formatCurrency, formatDate } from "@/lib/format";

interface ProcessPayoutModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: (partnerName: string) => void;
}

/** Quick action: the payouts waiting for review (real data); approve / reject open the usual confirmations. */
export function ProcessPayoutModal({ open, onOpenChange }: ProcessPayoutModalProps) {
  const list = usePayouts(
    { status: "pending,under_review", sort: "requested", direction: "asc", per_page: 10 },
    open,
  );
  const options = usePayoutOptions(open);
  const actions = usePayoutActions();
  const can = options.data?.can;
  const rows = list.data?.items ?? [];

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="grid size-10 place-items-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-950/40 dark:text-violet-400">
                <ArrowUpRight className="size-5" />
              </div>
              <div>
                <DialogTitle className="text-base font-semibold">
                  Process Payout Requests
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Payout requests waiting for review. Approving keeps the amount reserved until
                  it&apos;s paid; rejecting returns it to the affiliate&apos;s available balance.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-4 pt-2">
            <div className="overflow-hidden rounded-xl border border-border bg-card">
              {list.error && !list.data ? (
                <ErrorState title="We couldn't load payout requests" onRetry={list.refetch} />
              ) : list.loading ? (
                <div className="space-y-2 p-4" aria-busy="true">
                  <Skeleton className="h-10" />
                  <Skeleton className="h-10" />
                  <Skeleton className="h-10" />
                </div>
              ) : rows.length === 0 ? (
                <EmptyState
                  title="No payout requests waiting"
                  description="New requests appear here when affiliates ask to be paid."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-left text-xs">
                    <thead className="border-b border-border bg-muted/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-3.5 py-2.5">Affiliate / Method</th>
                        <th className="px-3.5 py-2.5 text-right">Requested</th>
                        <th className="px-3.5 py-2.5">Date</th>
                        <th className="px-3.5 py-2.5">Status</th>
                        <th className="px-3.5 py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {rows.map((r) => (
                        <tr key={r.id} className="transition-colors hover:bg-muted/30">
                          <td className="px-3.5 py-3">
                            <p className="font-semibold text-foreground">{r.affiliate.name}</p>
                            <p className="text-[11px] text-muted-foreground">
                              {r.id} · {r.methodLabel}
                              {r.account ? ` · ${r.account}` : ""}
                            </p>
                          </td>
                          <td className="px-3.5 py-3 text-right font-semibold text-foreground">
                            {formatCurrency(r.amount)}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-3 text-muted-foreground">
                            {r.requestedAt ? formatDate(r.requestedAt) : "—"}
                          </td>
                          <td className="px-3.5 py-3">
                            <PayoutStatusBadge status={r.status} />
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-3 text-right">
                            {can?.approve ? (
                              <div className="flex items-center justify-end gap-1.5">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => actions.run("reject", r)}
                                  className="h-7 px-2 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                                >
                                  <X className="mr-1 size-3" />
                                  Reject
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => actions.run("approve", r)}
                                  className="h-7 bg-emerald-600 px-2 text-xs text-white hover:bg-emerald-700"
                                >
                                  <Check className="mr-1 size-3" />
                                  Approve
                                </Button>
                              </div>
                            ) : (
                              <span className="text-[11px] italic text-muted-foreground">
                                View only
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <DialogFooter className="flex-col items-center justify-between gap-2 pt-1 sm:flex-row">
              <Button
                asChild
                variant="link"
                size="sm"
                className="h-auto p-0 text-xs text-muted-foreground"
              >
                <Link to="/payouts" onClick={() => onOpenChange(false)}>
                  Open full Payouts operations page <ExternalLink className="ml-1 size-3" />
                </Link>
              </Button>
              <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                Close
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
      {actions.dialogs}
    </>
  );
}
