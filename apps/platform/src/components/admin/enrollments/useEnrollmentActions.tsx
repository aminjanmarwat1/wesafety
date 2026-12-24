import { useState } from "react";
import { toast } from "sonner";
import { useEnrollmentMutations } from "@/hooks/useAdminEnrollments";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { CancelEnrollmentDialog } from "./CancelEnrollmentDialog";
import { EditEnrollmentDialog } from "./EditEnrollmentDialog";
import { activateLabel } from "./enrollmentMeta";
import type { EnrollmentRow } from "./enrollmentTypes";

export type EnrollmentAction = "complete" | "cancel" | "suspend" | "activate" | "edit";

/**
 * Complete / cancel / suspend / activate (resume, reactivate) / edit with confirmations —
 * shared by the list and the detail page. The API enforces the lifecycle and permissions.
 */
export function useEnrollmentActions() {
  const { complete, cancel, suspend, activate } = useEnrollmentMutations();
  const [completing, setCompleting] = useState<EnrollmentRow | null>(null);
  const [cancelling, setCancelling] = useState<EnrollmentRow | null>(null);
  const [suspending, setSuspending] = useState<EnrollmentRow | null>(null);
  const [editing, setEditing] = useState<EnrollmentRow | null>(null);

  async function doActivate(row: EnrollmentRow) {
    const verb = activateLabel(row.status);
    try {
      await activate(row.id);
      toast.success(
        verb === "Activate"
          ? `${row.id} is active — ${row.studentName} can start ${row.courseTitle}.`
          : `${row.studentName}'s access to ${row.courseTitle} is restored.`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : `Couldn't ${verb.toLowerCase()} the enrollment.`);
    }
  }

  function run(action: EnrollmentAction, row: EnrollmentRow) {
    if (action === "complete") setCompleting(row);
    if (action === "cancel") setCancelling(row);
    if (action === "suspend") setSuspending(row);
    if (action === "edit") setEditing(row);
    if (action === "activate") void doActivate(row);
  }

  const dialogs = (
    <>
      <ConfirmDialog
        open={completing !== null}
        onOpenChange={(open) => !open && setCompleting(null)}
        title={`Mark ${completing?.id} as completed?`}
        description={`${completing?.studentName}'s progress is set to 100% and ${completing?.courseTitle} is recorded as finished today. Completed enrollments can't be changed afterwards.`}
        confirmLabel="Mark completed"
        onConfirm={async () => {
          const row = completing!;
          try {
            await complete(row.id);
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Couldn't update the enrollment.");
            throw error;
          }
          toast.success(`${row.studentName} completed ${row.courseTitle}.`);
        }}
      />
      <ConfirmDialog
        open={suspending !== null}
        onOpenChange={(open) => !open && setSuspending(null)}
        title={`Suspend ${suspending?.id}?`}
        description={`${suspending?.studentName}'s access to ${suspending?.courseTitle} is paused. Progress and history are kept, and you can resume it at any time.`}
        confirmLabel="Suspend"
        onConfirm={async () => {
          const row = suspending!;
          try {
            await suspend(row.id);
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Couldn't suspend the enrollment.");
            throw error;
          }
          toast.success(`${row.id} suspended.`);
        }}
      />
      <CancelEnrollmentDialog
        enrollment={cancelling}
        onClose={() => setCancelling(null)}
        onConfirm={async (reason) => {
          const row = cancelling!;
          await cancel(row.id, reason);
          toast.success(`${row.id} cancelled — ${row.studentName} no longer has access.`, {
            description: row.order ? `Order ${row.order.number} isn't changed here.` : undefined,
          });
        }}
      />
      <EditEnrollmentDialog enrollment={editing} onClose={() => setEditing(null)} />
    </>
  );

  return { run, dialogs };
}
