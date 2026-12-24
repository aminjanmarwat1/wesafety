import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Check, Coins, ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { apiErrorMessage } from "@/hooks/useAffiliates";
import { useCan } from "@/hooks/useCan";
import { useCommissionMutations, useCommissionsList } from "@/hooks/useCommissions";
import { formatCurrency } from "@/lib/format";
import { formatDay } from "@/components/admin/students/studentMeta";

interface ApproveCommissionModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: (details: string) => void;
}

/** Real pending commissions (oldest validation first); approving releases one before its validation period ends. */
export function ApproveCommissionModal({
  open,
  onOpenChange,
  onSuccess,
}: ApproveCommissionModalProps) {
  const can = useCan();
  const list = useCommissionsList(
    { status: "pending", sort: "available", direction: "asc", per_page: 8 },
    open,
  );
  const { approve } = useCommissionMutations();
  const [busy, setBusy] = useState<string | null>(null);
  const items = list.data?.items ?? [];

  async function handleApprove(id: string, amount: number, partner: string) {
    setBusy(id);
    try {
      await approve(id);
      toast.success(`${formatCurrency(amount)} for ${partner} is available.`, {
        description: "Approved before the end of its validation period.",
      });
      onSuccess?.(`${formatCurrency(amount)} to ${partner}`);
    } catch (error) {
      toast.error(apiErrorMessage(error, "Couldn't approve the commission."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="grid size-10 place-items-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400">
              <Coins className="size-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-semibold">
                Review Pending Commissions
              </DialogTitle>
              <DialogDescription className="text-xs">
                Commissions in their validation period. They become available automatically —
                approve early only when no refund is expected.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 pt-2">
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            {list.loading ? (
              <p className="px-4 py-6 text-center text-xs text-muted-foreground">Loading…</p>
            ) : list.error ? (
              <p className="px-4 py-6 text-center text-xs text-destructive">
                Couldn't load pending commissions.
              </p>
            ) : items.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-muted-foreground">
                No commissions are pending.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-3.5 py-2.5">Partner / Order</th>
                    <th className="px-3.5 py-2.5 text-right">Order Sale</th>
                    <th className="px-3.5 py-2.5 text-right">Commission</th>
                    <th className="px-3.5 py-2.5">Available</th>
                    <th className="px-3.5 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {items.map((item) => (
                    <tr key={item.id} className="transition-colors hover:bg-muted/30">
                      <td className="px-3.5 py-3">
                        <p className="font-semibold text-foreground">{item.affiliate.name}</p>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          {item.id} · {item.order.id}
                        </p>
                      </td>
                      <td className="px-3.5 py-3 text-right text-muted-foreground">
                        {formatCurrency(item.basis)}
                      </td>
                      <td className="px-3.5 py-3 text-right">
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          {formatCurrency(item.payable)}
                        </span>
                        <span className="ml-1 text-[10px] text-muted-foreground">
                          ({item.rateSummary})
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3 text-muted-foreground">
                        <Badge
                          variant="outline"
                          className="border-amber-200 bg-amber-50 text-[10px] text-amber-700"
                        >
                          {formatDay(item.validationEndsAt)}
                        </Badge>
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3 text-right">
                        {can("commissions.edit") ? (
                          <Button
                            type="button"
                            size="sm"
                            disabled={busy !== null}
                            onClick={() =>
                              void handleApprove(item.id, item.payable, item.affiliate.name)
                            }
                            className="h-7 bg-emerald-600 px-2 text-xs text-white hover:bg-emerald-700"
                          >
                            {busy === item.id ? (
                              <Loader2 className="mr-1 size-3 animate-spin" />
                            ) : (
                              <Check className="mr-1 size-3" />
                            )}
                            Approve
                          </Button>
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
            )}
          </div>

          <DialogFooter className="flex-col items-center justify-between gap-2 pt-1 sm:flex-row">
            <Button
              asChild
              variant="link"
              size="sm"
              className="h-auto p-0 text-xs text-muted-foreground"
            >
              <Link to="/commissions" onClick={() => onOpenChange(false)}>
                Open full Commissions ledger <ExternalLink className="ml-1 size-3" />
              </Link>
            </Button>
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
