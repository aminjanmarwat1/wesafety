import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { useLoyaltyMutations } from "@/hooks/useLoyalty";
import type { RewardStatus } from "@/api/loyalty";
import { ConfirmDialog } from "../common/ConfirmDialog";

export type RewardAction = "publish" | "archive" | "restore" | "delete";

interface Target {
  id: string;
  name: string;
  redemptions: number;
}

const NEXT_STATUS: Record<Exclude<RewardAction, "delete">, RewardStatus> = {
  publish: "active",
  archive: "archived",
  restore: "active",
};

/** Publish / archive / restore / delete with a confirmation — shared by the list and the edit page. */
export function useRewardActions({ afterDelete }: { afterDelete?: "list" } = {}) {
  const m = useLoyaltyMutations();
  const navigate = useNavigate();
  const [pending, setPending] = useState<{ action: RewardAction; target: Target } | null>(null);

  const copy = pending
    ? {
        publish: {
          title: `Publish “${pending.target.name}”?`,
          description:
            "Members will see it in the rewards catalogue and can redeem it straight away.",
          confirm: "Publish reward",
        },
        archive: {
          title: `Archive “${pending.target.name}”?`,
          description:
            pending.target.redemptions > 0
              ? `It's hidden from members. ${pending.target.redemptions} past redemptions stay in the records, and open ones are still fulfilled.`
              : "It's hidden from members. You can restore it later.",
          confirm: "Archive reward",
        },
        restore: {
          title: `Restore “${pending.target.name}”?`,
          description: "It goes back into the catalogue and members can redeem it again.",
          confirm: "Restore reward",
        },
        delete: {
          title: `Delete “${pending.target.name}”?`,
          description: "This draft is removed for good. It was never redeemed.",
          confirm: "Delete draft",
        },
      }[pending.action]
    : null;

  const dialogs = (
    <ConfirmDialog
      open={pending !== null}
      onOpenChange={(o) => !o && setPending(null)}
      title={copy?.title ?? ""}
      description={copy?.description ?? ""}
      confirmLabel={copy?.confirm ?? ""}
      destructive={pending?.action === "delete" || pending?.action === "archive"}
      onConfirm={async () => {
        const p = pending!;
        try {
          if (p.action === "delete") {
            await m.deleteReward(p.target.id);
            toast.success(`“${p.target.name}” deleted.`);
            if (afterDelete === "list") void navigate({ to: "/admin/loyalty/rewards" });
          } else {
            await m.setRewardStatus(p.target.id, NEXT_STATUS[p.action]);
            toast.success(
              p.action === "archive"
                ? `“${p.target.name}” archived.`
                : `“${p.target.name}” is live in the catalogue.`,
            );
          }
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Couldn't update the reward.");
          throw error;
        }
      }}
    />
  );

  return { run: (action: RewardAction, target: Target) => setPending({ action, target }), dialogs };
}
