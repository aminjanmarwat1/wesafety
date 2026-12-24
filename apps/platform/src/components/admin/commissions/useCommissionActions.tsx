import { useState } from "react";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import { useCommissionMutations } from "@/hooks/useCommissions";
import { apiErrorMessage } from "@/hooks/useAffiliates";
import { formatCurrency } from "@/lib/format";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { ReasonDialog } from "../affiliates/AffiliateDialogs";
import { REVERSE_COMMISSION_REASONS } from "./commissionMeta";

export type CommissionAction = "approve" | "reverse" | "restore";

interface Target {
  id: string;
  status: string;
  payable: number;
  affiliate: { name: string };
}

/** Approve early / void (reverse) with a reason / restore — shared by every commission page. */
export function useCommissionActions() {
  const { approve, reverse, restore } = useCommissionMutations();
  const [approving, setApproving] = useState<Target | null>(null);
  const [reversing, setReversing] = useState<Target | null>(null);

  async function doRestore(target: Target) {
    try {
      const d = await restore(target.id);
      toast.success(`${target.id} restored — now ${d.commission.statusLabel.toLowerCase()}.`);
    } catch (error) {
      toast.error(apiErrorMessage(error, "Couldn't restore the commission."));
    }
  }

  function run(action: CommissionAction, target: Target) {
    if (action === "approve") setApproving(target);
    else if (action === "reverse") setReversing(target);
    else void doRestore(target);
  }

  const pending = reversing?.status === "pending";
  const dialogs = (
    <>
      <ConfirmDialog
        open={approving !== null}
        onOpenChange={(open) => !open && setApproving(null)}
        title={`Approve ${approving?.id} early?`}
        description={`${approving ? formatCurrency(approving.payable) : ""} for ${approving?.affiliate.name} becomes available now instead of after the validation period. A later refund still reverses it.`}
        confirmLabel="Approve commission"
        onConfirm={async () => {
          const target = approving!;
          try {
            await approve(target.id);
          } catch (error) {
            toast.error(apiErrorMessage(error, "Couldn't approve the commission."));
            throw error;
          }
          toast.success(`${target.id} is available.`);
        }}
      />
      <ReasonDialog
        target={reversing ? { id: reversing.id, name: reversing.id } : null}
        title={pending ? `Cancel ${reversing?.id}?` : `Reverse ${reversing?.id}?`}
        description={`${reversing?.affiliate.name} won't be paid ${reversing ? formatCurrency(reversing.payable) : ""} for this sale${pending ? " — it's still in validation, so it is cancelled" : ""}. The record and its history are kept, and it can be restored if this was a mistake.`}
        reasons={REVERSE_COMMISSION_REASONS}
        confirmLabel={pending ? "Cancel commission" : "Reverse commission"}
        onClose={() => setReversing(null)}
        onConfirm={async (reason) => {
          try {
            await reverse(reversing!.id, reason);
          } catch (error) {
            throw new Error(
              error instanceof ApiError
                ? apiErrorMessage(error, error.message)
                : "Couldn't void the commission.",
            );
          }
          toast.success(`${reversing!.id} ${pending ? "cancelled" : "reversed"}.`);
        }}
      />
    </>
  );

  return { run, dialogs };
}
