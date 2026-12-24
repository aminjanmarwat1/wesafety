import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { orderErrorMessage, useOrderMutations } from "@/hooks/useAdminOrders";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { CancelDialog, RecordPaymentDialog, RefundDialog } from "./OrderDialogs";
import { exportOrdersCsv } from "./orderMeta";
import type { Order } from "./orderTypes";

export type OrderAction = "refund" | "cancel" | "print" | "export" | "payment" | "complete";

/** Refund / cancel / record payment / complete dialogs plus print and export — list and details. */
export function useOrderActions({
  printInPlace = false,
  hasEnrollments = false,
}: { printInPlace?: boolean; hasEnrollments?: boolean } = {}) {
  const navigate = useNavigate();
  const { complete } = useOrderMutations();
  const [refunding, setRefunding] = useState<Order | null>(null);
  const [cancelling, setCancelling] = useState<Order | null>(null);
  const [paying, setPaying] = useState<Order | null>(null);
  const [completing, setCompleting] = useState<Order | null>(null);

  function run(action: OrderAction, order: Order) {
    if (action === "refund") setRefunding(order);
    if (action === "cancel") setCancelling(order);
    if (action === "payment") setPaying(order);
    if (action === "complete") setCompleting(order);
    if (action === "export") {
      exportOrdersCsv([order], `${order.id}.csv`);
      toast.success(`${order.id} exported.`);
    }
    if (action === "print") {
      if (printInPlace) window.print();
      else void navigate({ to: "/admin/orders/$id", params: { id: order.id }, search: { print: true } });
    }
  }

  const dialogs = (
    <>
      <RefundDialog order={refunding} hasEnrollments={hasEnrollments} onClose={() => setRefunding(null)} />
      <CancelDialog order={cancelling} onClose={() => setCancelling(null)} />
      <RecordPaymentDialog order={paying} onClose={() => setPaying(null)} />
      <ConfirmDialog
        open={completing !== null}
        onOpenChange={(open) => !open && setCompleting(null)}
        title={`Mark ${completing?.id} as completed?`}
        description="The order is fully paid. Completing it records that it has been fulfilled."
        confirmLabel="Mark completed"
        onConfirm={async () => {
          const order = completing!;
          try {
            await complete(order.id);
          } catch (error) {
            toast.error(orderErrorMessage(error, "Couldn't complete the order."));
            throw error;
          }
          toast.success(`${order.id} completed.`);
        }}
      />
    </>
  );
  return { run, dialogs };
}
