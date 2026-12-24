import { useState } from "react";
import { toast } from "sonner";
import { useSalesAgentMutations } from "@/hooks/useAdminSalesAgents";
import { formatCurrency } from "@/lib/format";
import type { SalesAgentStatus } from "@/api/salesAgents";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { NumberDialog } from "./AgentDialogs";

export type AgentAction = "target" | "rate" | "active" | "on_leave" | "inactive";

export interface AgentTarget {
  id: string;
  name: string;
  status: SalesAgentStatus;
  monthlyTarget: number;
  commissionRate: number;
}

const message = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback;

/** Target / rate / status changes with their dialogs — shared by the list and profile. */
export function useAgentActions() {
  const m = useSalesAgentMutations();
  const [targeting, setTargeting] = useState<AgentTarget | null>(null);
  const [rating, setRating] = useState<AgentTarget | null>(null);
  const [deactivating, setDeactivating] = useState<AgentTarget | null>(null);

  async function setStatus(agent: AgentTarget, status: SalesAgentStatus) {
    try {
      await m.setStatus(agent.id, status);
      toast.success(
        status === "active"
          ? `${agent.name} is active again and gets new leads.`
          : status === "on_leave"
            ? `${agent.name} is on leave — new leads go to the rest of the team.`
            : `${agent.name} was deactivated.`,
      );
    } catch (error) {
      toast.error(message(error, "Couldn't update the status."));
      throw error;
    }
  }

  function run(action: AgentAction, agent: AgentTarget) {
    if (action === "target") setTargeting(agent);
    if (action === "rate") setRating(agent);
    if (action === "inactive") setDeactivating(agent);
    if (action === "active" || action === "on_leave") void setStatus(agent, action).catch(() => {});
  }

  const dialogs = (
    <>
      <NumberDialog
        kind="target"
        target={
          targeting
            ? { id: targeting.id, name: targeting.name, value: targeting.monthlyTarget }
            : null
        }
        onClose={() => setTargeting(null)}
        onConfirm={async (value) => {
          await m.setTarget(targeting!.id, value);
          toast.success(`${targeting!.name}'s target is now ${formatCurrency(value)} a month.`);
        }}
      />
      <NumberDialog
        kind="rate"
        target={rating ? { id: rating.id, name: rating.name, value: rating.commissionRate } : null}
        onClose={() => setRating(null)}
        onConfirm={async (value) => {
          await m.setRate(rating!.id, value);
          toast.success(`${rating!.name} now earns ${value}% on new sales.`);
        }}
      />
      <ConfirmDialog
        open={deactivating !== null}
        onOpenChange={(open) => !open && setDeactivating(null)}
        destructive
        title={`Deactivate ${deactivating?.name}?`}
        description="They stop receiving leads and can't sign in to the sales portal. Their customers, sales history and earned commission are kept."
        confirmLabel="Deactivate"
        onConfirm={() => setStatus(deactivating!, "inactive")}
      />
    </>
  );

  return { run, dialogs };
}
