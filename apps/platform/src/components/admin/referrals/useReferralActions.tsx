import { useState } from "react";
import { toast } from "sonner";
import type { ApiReferral } from "@/api/referrals";
import { apiErrorMessage, useAffiliateMutations } from "@/hooks/useAffiliates";
import { ReasonDialog } from "../affiliates/AffiliateDialogs";
import { REJECT_REFERRAL_REASONS } from "./referralMeta";

export type ReferralAction = "reject" | "restore";

/** Reject / restore (staff review, referrals.edit) — shared by the list and the detail page. */
export function useReferralActions() {
  const { rejectReferral, restoreReferral } = useAffiliateMutations();
  const [rejecting, setRejecting] = useState<ApiReferral | null>(null);

  async function doRestore(referral: ApiReferral) {
    try {
      await restoreReferral(referral.id);
      toast.success(`${referral.id} restored.`);
    } catch (error) {
      toast.error(apiErrorMessage(error, "Couldn't restore the referral."));
    }
  }

  function run(action: ReferralAction, referral: ApiReferral) {
    if (action === "reject") setRejecting(referral);
    if (action === "restore") void doRestore(referral);
  }

  const dialogs = (
    <ReasonDialog
      target={rejecting ? { id: rejecting.id, name: rejecting.id } : null}
      title={`Reject ${rejecting?.id}?`}
      description={`${rejecting?.customer?.name ?? "This visitor"}, referred by ${rejecting?.affiliate.name}. Rejected referrals never count for the affiliate; orders keep their history.`}
      reasons={REJECT_REFERRAL_REASONS}
      confirmLabel="Reject referral"
      onClose={() => setRejecting(null)}
      onConfirm={async (reason) => {
        try {
          await rejectReferral(rejecting!.id, reason);
        } catch (error) {
          throw new Error(apiErrorMessage(error, "Couldn't reject the referral."));
        }
        toast.success(`${rejecting!.id} rejected.`);
      }}
    />
  );

  return { run, dialogs };
}
