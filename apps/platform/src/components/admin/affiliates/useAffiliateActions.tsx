import { useState } from "react";
import { toast } from "sonner";
import { referralUrl, type ApiAffiliateStatus } from "@/api/affiliates";
import { apiErrorMessage, useAffiliateMutations } from "@/hooks/useAffiliates";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { RateDialog, ReasonDialog } from "./AffiliateDialogs";
import { REJECT_REASONS, SUSPEND_REASONS, copyText } from "./affiliateMeta";

export type AffiliateAction =
  "approve" | "reject" | "suspend" | "reactivate" | "deactivate" | "copyLink" | "rate";

export interface AffiliateTarget {
  /** AFF-0001 */
  id: string;
  name: string;
  status: ApiAffiliateStatus;
  referralCode: string;
  commissionRate: number | null;
}

/** The affiliate's referral link: their partner code on the learner sign-up page. */
export const partnerLink = (code: string) =>
  referralUrl(`/student/register?ref=${encodeURIComponent(code)}`);

/** Approve / reject / suspend / reactivate / deactivate / rate with their dialogs — list and profile (real API). */
export function useAffiliateActions(maxRate?: number) {
  const m = useAffiliateMutations();
  const [approving, setApproving] = useState<AffiliateTarget | null>(null);
  const [rejecting, setRejecting] = useState<AffiliateTarget | null>(null);
  const [suspending, setSuspending] = useState<AffiliateTarget | null>(null);
  const [deactivating, setDeactivating] = useState<AffiliateTarget | null>(null);
  const [rating, setRating] = useState<AffiliateTarget | null>(null);

  async function reactivate(target: AffiliateTarget) {
    try {
      await m.activate(target.id);
      toast.success(`${target.name} is active again — their referral links work.`);
    } catch (error) {
      toast.error(apiErrorMessage(error, "Couldn't reactivate the affiliate."));
    }
  }

  function run(action: AffiliateAction, target: AffiliateTarget) {
    if (action === "approve") setApproving(target);
    if (action === "reject") setRejecting(target);
    if (action === "suspend") setSuspending(target);
    if (action === "deactivate") setDeactivating(target);
    if (action === "rate") setRating(target);
    if (action === "reactivate") void reactivate(target);
    if (action === "copyLink")
      copyText(partnerLink(target.referralCode)).then(
        () => toast.success(`${target.name}'s referral link copied.`),
        () => toast.error("Couldn't copy — your browser blocked clipboard access."),
      );
  }

  const dialogs = (
    <>
      <ConfirmDialog
        open={approving !== null}
        onOpenChange={(open) => !open && setApproving(null)}
        title={`Approve ${approving?.name}?`}
        description={`Their referral code ${approving?.referralCode} starts working right away and they can sign in to the partner portal.`}
        confirmLabel="Approve affiliate"
        onConfirm={async () => {
          const target = approving!;
          try {
            await m.approve(target.id);
          } catch (error) {
            toast.error(apiErrorMessage(error, "Couldn't approve the affiliate."));
            throw error;
          }
          toast.success(`${target.name} is now an active affiliate.`);
        }}
      />
      <ReasonDialog
        target={rejecting}
        title={`Reject ${rejecting?.name}'s application?`}
        description="They won't be able to sign in. The reason is kept on their record."
        reasons={REJECT_REASONS}
        confirmLabel="Reject application"
        onClose={() => setRejecting(null)}
        onConfirm={async (reason) => {
          try {
            await m.reject(rejecting!.id, reason);
          } catch (error) {
            throw new Error(apiErrorMessage(error, "Couldn't reject the application."));
          }
          toast.success(`${rejecting!.name}'s application was rejected.`);
        }}
      />
      <ReasonDialog
        target={suspending}
        title={`Suspend ${suspending?.name}?`}
        description="Their links stop attributing new referrals until you reactivate them. Past referrals and orders keep their attribution."
        reasons={SUSPEND_REASONS}
        confirmLabel="Suspend affiliate"
        onClose={() => setSuspending(null)}
        onConfirm={async (reason) => {
          try {
            await m.suspend(suspending!.id, reason);
          } catch (error) {
            throw new Error(apiErrorMessage(error, "Couldn't suspend the affiliate."));
          }
          toast.success(`${suspending!.name} was suspended.`);
        }}
      />
      <ConfirmDialog
        open={deactivating !== null}
        onOpenChange={(open) => !open && setDeactivating(null)}
        title={`Deactivate ${deactivating?.name}?`}
        description="Their partner sign-in is disabled and their links stop attributing. Nothing is deleted — referrals, orders and history are kept, and you can reactivate them later."
        confirmLabel="Deactivate affiliate"
        destructive
        onConfirm={async () => {
          const target = deactivating!;
          try {
            await m.deactivate(target.id);
          } catch (error) {
            toast.error(apiErrorMessage(error, "Couldn't deactivate the affiliate."));
            throw error;
          }
          toast.success(`${target.name} was deactivated.`);
        }}
      />
      <RateDialog
        target={rating ? { id: rating.id, name: rating.name, rate: rating.commissionRate } : null}
        maxRate={maxRate}
        onClose={() => setRating(null)}
        onConfirm={async (rate) => {
          try {
            await m.update(rating!.id, { commissionRate: rate });
          } catch (error) {
            throw new Error(apiErrorMessage(error, "Couldn't update the rate."));
          }
          toast.success(
            rate === null
              ? `${rating!.name} now follows each course's own rate.`
              : `${rating!.name}'s rate is now ${rate}%.`,
            {
              description: "Applies to future sales — commissions already earned keep their rate.",
            },
          );
        }}
      />
    </>
  );

  return { run, dialogs };
}
