import { CheckCircle2, Clock, Copy, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { errorMessage } from "@/api/client";
import type { MyReward, RedeemResult } from "@/api/loyalty";
import { useLoyaltyMutations } from "@/hooks/useLoyalty";
import { formatNumber } from "@/lib/format";
import { copyText } from "../studentMeta";

/** Confirm, then show the code (digital) or the pending request (needs approval). Remount (key) per reward. */
export function RedeemRewardDialog({
  reward,
  available,
  onClose,
}: {
  reward: MyReward | null;
  available: number;
  onClose: () => void;
}) {
  const { redeem } = useLoyaltyMutations();
  // One key per dialog: a double click redeems once.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RedeemResult | null>(null);

  async function confirm() {
    if (!reward) return;
    setBusy(true);
    try {
      const r = await redeem(reward.id, idempotencyKey);
      setResult(r);
      toast.success(r.redemption.status === "completed" ? "Reward redeemed" : "Reward requested", {
        description: r.redemption.code
          ? `${reward.title} · ${r.redemption.code}`
          : `${reward.title} · waiting for TST to approve`,
      });
    } catch (e) {
      toast.error(errorMessage(e, "We couldn't redeem this reward."));
    } finally {
      setBusy(false);
    }
  }

  const done = result?.redemption;
  return (
    <Dialog open={reward !== null} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        {reward && !done ? (
          <>
            <DialogHeader>
              <DialogTitle>Redeem {reward.title}?</DialogTitle>
              <DialogDescription>{reward.description}</DialogDescription>
            </DialogHeader>
            <dl className="space-y-2 rounded-lg border border-border bg-surface p-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Available points</dt>
                <dd className="tabular font-medium">{formatNumber(available)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Reward</dt>
                <dd className="tabular font-medium text-destructive">
                  −{formatNumber(reward.points)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-border pt-2">
                <dt className="font-medium">Balance after</dt>
                <dd className="tabular font-semibold">{formatNumber(available - reward.points)}</dd>
              </div>
            </dl>
            {reward.fulfilment === "physical" ? (
              <p className="text-xs text-muted-foreground">
                We deliver this reward. Your request is reviewed first; if it can't be fulfilled,
                your points come back.
              </p>
            ) : null}
            <DialogFooter>
              <Button variant="outline" onClick={onClose} disabled={busy}>
                Cancel
              </Button>
              <Button onClick={() => void confirm()} disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                {busy ? "Redeeming..." : `Redeem ${formatNumber(reward.points)} points`}
              </Button>
            </DialogFooter>
          </>
        ) : null}

        {reward && done ? (
          <>
            <DialogHeader className="items-center text-center sm:text-center">
              <span
                className={
                  done.code
                    ? "grid size-12 place-items-center rounded-full bg-success-soft text-success"
                    : "grid size-12 place-items-center rounded-full bg-warning-soft text-warning-foreground"
                }
              >
                {done.code ? <CheckCircle2 className="size-6" /> : <Clock className="size-6" />}
              </span>
              <DialogTitle className="mt-2">
                {done.code ? "Reward redeemed" : "Request received"}
              </DialogTitle>
              <DialogDescription>
                {done.code
                  ? "Use this code for your reward. It's also in your redemptions list."
                  : `${done.id} is waiting for TST to approve it. Your points are reserved until then.`}
              </DialogDescription>
            </DialogHeader>
            {done.code ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-primary/40 bg-primary-soft/40 px-4 py-3">
                <span className="font-mono text-lg font-semibold tracking-wider text-primary">
                  {done.code}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void copyText(done.code ?? "", "Voucher code")}
                >
                  <Copy className="size-4" />
                  Copy
                </Button>
              </div>
            ) : null}
            <p className="text-center text-xs text-muted-foreground">
              New balance:{" "}
              <span className="tabular font-medium text-foreground">
                {formatNumber(result.balance)} points
              </span>
            </p>
            <DialogFooter>
              <Button className="w-full sm:w-auto" onClick={onClose}>
                Done
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
