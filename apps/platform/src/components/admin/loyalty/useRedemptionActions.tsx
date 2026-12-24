import { useState } from "react";
import { toast } from "sonner";
import { useLoyaltyMutations } from "@/hooks/useLoyalty";
import { ReasonDialog } from "../affiliates/AffiliateDialogs";
import { REJECT_REDEMPTION_REASONS, pts } from "./loyaltyMeta";
import { ConfirmNoteDialog, type RedemptionTarget } from "./RedemptionConfirmDialog";

export type RedemptionAction = "approve" | "complete" | "reject";

type Target = RedemptionTarget;

/** Approve / mark delivered / reject, each behind a confirmation — shared by the list and drawer. */
export function useRedemptionActions() {
  const m = useLoyaltyMutations();
  const [confirming, setConfirming] = useState<{
    action: "approve" | "complete";
    target: Target;
  } | null>(null);
  const [rejecting, setRejecting] = useState<Target | null>(null);

  function run(action: RedemptionAction, target: Target) {
    if (action === "reject") setRejecting(target);
    else setConfirming({ action, target });
  }

  const dialogs = (
    <>
      <ConfirmNoteDialog
        action={confirming?.action ?? null}
        target={confirming?.target ?? null}
        onClose={() => setConfirming(null)}
        onConfirm={async (note) => {
          const { action, target } = confirming!;
          if (action === "approve") {
            const r = await m.approveRedemption(target.id, note);
            toast.success(
              r.status === "completed"
                ? `${target.id} approved — code ${r.code} sent to ${target.user.name}.`
                : `${target.id} approved for delivery.`,
            );
          } else {
            await m.completeRedemption(target.id, note);
            toast.success(`${target.id} marked as delivered.`);
          }
        }}
      />
      <ReasonDialog
        target={rejecting ? { id: rejecting.id, name: rejecting.user.name } : null}
        title={`Reject ${rejecting?.id}?`}
        description={`${rejecting ? pts(rejecting.points) : ""} go back to ${rejecting?.user.name}'s balance. The member is told why.`}
        reasons={REJECT_REDEMPTION_REASONS}
        confirmLabel="Reject redemption"
        onClose={() => setRejecting(null)}
        onConfirm={async (reason) => {
          await m.rejectRedemption(rejecting!.id, reason);
          toast.success(`${rejecting!.id} rejected — points returned.`);
        }}
      />
    </>
  );

  return { run, dialogs };
}
