import { useState } from "react";
import { toast } from "sonner";
import type { PayoutActionKey } from "@/api/payouts";
import { usePayoutMutations } from "@/hooks/usePayouts";
import { formatCurrency } from "@/lib/format";
import { ReasonDialog } from "../affiliates/AffiliateDialogs";
import { PayoutActionDialog, type ConfirmAction, type PayoutTarget } from "./PayoutActionDialog";
import { CANCEL_PAYOUT_REASONS, FAIL_PAYOUT_REASONS, REJECT_PAYOUT_REASONS } from "./payoutMeta";

type ReasonAction = "reject" | "cancel" | "fail";

const DONE: Record<ConfirmAction, (t: PayoutTarget) => string> = {
  review: (t) => `${t.id} is now under review.`,
  approve: (t) => `${t.id} approved — ${formatCurrency(t.amount)} to ${t.affiliate.name}.`,
  process: (t) => `${t.id} sent for payment.`,
  complete: (t) => `${t.id} paid — ${formatCurrency(t.amount)} to ${t.affiliate.name}.`,
};

const REASON_COPY: Record<
  ReasonAction,
  {
    title: (t: PayoutTarget) => string;
    description: (t: PayoutTarget) => string;
    reasons: string[];
    confirm: string;
    done: (t: PayoutTarget) => string;
  }
> = {
  reject: {
    title: (t) => `Reject ${t.id}?`,
    description: (t) =>
      `${t.affiliate.name} won't be paid ${formatCurrency(t.amount)} now. The amount goes back to their available balance.`,
    reasons: REJECT_PAYOUT_REASONS,
    confirm: "Reject payout",
    done: (t) => `${t.id} rejected — ${formatCurrency(t.amount)} returned to the wallet.`,
  },
  cancel: {
    title: (t) => `Cancel ${t.id}?`,
    description: (t) =>
      `The ${formatCurrency(t.amount)} reserved for this payout goes back to ${t.affiliate.name}'s available balance.`,
    reasons: CANCEL_PAYOUT_REASONS,
    confirm: "Cancel payout",
    done: (t) => `${t.id} cancelled — ${formatCurrency(t.amount)} returned to the wallet.`,
  },
  fail: {
    title: (t) => `Mark ${t.id} as failed?`,
    description: (t) =>
      `Use this when the bank or provider couldn't deliver the payment. ${formatCurrency(t.amount)} goes back to ${t.affiliate.name}'s available balance.`,
    reasons: FAIL_PAYOUT_REASONS,
    confirm: "Mark failed",
    done: (t) => `${t.id} marked failed — ${formatCurrency(t.amount)} returned to the wallet.`,
  },
};

/** Every payout action opens a confirmation modal — shared by the lists and the detail views. */
export function usePayoutActions() {
  const m = usePayoutMutations();
  const [confirming, setConfirming] = useState<{
    action: ConfirmAction;
    target: PayoutTarget;
  } | null>(null);
  const [reasoning, setReasoning] = useState<{ action: ReasonAction; target: PayoutTarget } | null>(
    null,
  );

  function run(action: PayoutActionKey, target: PayoutTarget) {
    if (action === "reject" || action === "cancel" || action === "fail")
      setReasoning({ action, target });
    else setConfirming({ action, target });
  }

  async function confirm(action: ConfirmAction, value: string) {
    const t = confirming!.target;
    if (action === "review") await m.review(t.id);
    else if (action === "approve") await m.approve(t.id, value);
    else if (action === "process") await m.process(t.id, value);
    else await m.complete(t.id, value);
    toast.success(DONE[action](t));
  }

  const copy = reasoning ? REASON_COPY[reasoning.action] : null;
  const dialogs = (
    <>
      <PayoutActionDialog
        action={confirming?.action ?? null}
        target={confirming?.target ?? null}
        onClose={() => setConfirming(null)}
        onConfirm={confirm}
      />
      <ReasonDialog
        target={
          reasoning ? { id: reasoning.target.id, name: reasoning.target.affiliate.name } : null
        }
        title={reasoning && copy ? copy.title(reasoning.target) : ""}
        description={reasoning && copy ? copy.description(reasoning.target) : ""}
        reasons={copy?.reasons ?? []}
        confirmLabel={copy?.confirm ?? ""}
        onClose={() => setReasoning(null)}
        onConfirm={async (reason) => {
          const { action, target } = reasoning!;
          if (action === "reject") await m.reject(target.id, reason);
          else if (action === "cancel") await m.cancel(target.id, reason);
          else await m.fail(target.id, reason);
          toast.success(REASON_COPY[action].done(target));
        }}
      />
    </>
  );

  return { run, dialogs };
}
