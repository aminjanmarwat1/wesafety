import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { errorMessage } from "@/api/client";
import type { EnrollmentDetail } from "@/api/enrollments";
import { Button } from "@/components/ui/button";
import { DataCard } from "@/components/common/StatCard";
import { useCan } from "@/hooks/useCan";
import { useLmsActions } from "@/hooks/useLms";
import { ToneBadge } from "../affiliates/AffiliateBits";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { formatDateTime } from "../orders/orderMeta";
import { LMS_SYNC, LMS_VERIFY_MESSAGE } from "./lmsMeta";

/**
 * The enrollment's external-LMS counterpart: whether the learner is enrolled in the LMS, the last
 * error if it failed, and Retry (idempotent — never enrolls twice). Payment and enrollment are
 * never changed by an LMS failure.
 */
export function LmsSyncCard({
  enrollmentId,
  status,
  lms,
}: {
  enrollmentId: string;
  status: string;
  lms: EnrollmentDetail["lms"];
}) {
  const can = useCan();
  const { retry } = useLmsActions();
  const [busy, setBusy] = useState(false);
  const sync = lms.sync;
  const meta = sync ? LMS_SYNC[sync.status] : null;
  const canRetry =
    lms.enabled &&
    can("enrollments.edit") &&
    ["active", "suspended", "cancelled"].includes(status) &&
    sync?.status !== "enrolled" &&
    !(sync?.status === "unenrolled" && status !== "active");

  const [verify, setVerify] = useState(false);

  async function onRetry(confirmed = false) {
    setBusy(true);
    try {
      const r = await retry(enrollmentId, confirmed);
      const s = r.sync?.status;
      if (s === "enrolled") toast.success("The learner is enrolled in the LMS.");
      else if (s === "failed") toast.error(r.sync?.lastError ?? "The LMS sync failed again.");
      else toast(s ? LMS_SYNC[s].label : "Nothing to sync.");
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't retry the LMS sync."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <DataCard title="Online learning (LMS)">
      {!lms.enabled && !sync ? (
        <p className="text-sm text-muted-foreground">
          The LMS integration is off, so this enrollment isn't sent to the LMS.
        </p>
      ) : !sync ? (
        <p className="text-sm text-muted-foreground">
          {status === "active"
            ? "Not sent to the LMS yet."
            : "Enrollments go to the LMS once they're active (paid)."}
        </p>
      ) : (
        <dl className="space-y-1.5 text-sm">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">Status</dt>
            <dd>{meta ? <ToneBadge tone={meta.tone} label={meta.label} /> : null}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">Reference</dt>
            <dd className="font-mono text-xs">{sync.externalRef}</dd>
          </div>
          {sync.lmsCourseId ? (
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">LMS course</dt>
              <dd className="font-mono text-xs">{sync.lmsCourseId}</dd>
            </div>
          ) : null}
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">Attempts</dt>
            <dd className="tabular">{sync.attempts}</dd>
          </div>
          {sync.syncedAt ? (
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Synced</dt>
              <dd>{formatDateTime(sync.syncedAt)}</dd>
            </div>
          ) : null}
          {sync.lastError ? (
            <p className="mt-2 rounded-lg bg-destructive-soft/50 px-3 py-2 text-xs text-destructive">
              {sync.lastError}
            </p>
          ) : null}
        </dl>
      )}
      {canRetry ? (
        <Button
          variant="outline"
          size="sm"
          className="mt-3 w-full"
          onClick={() => (sync?.status === "unknown" ? setVerify(true) : void onRetry())}
          disabled={busy}
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
          Retry LMS sync
        </Button>
      ) : null}
      <p className="mt-3 text-[11px] text-muted-foreground">
        The payment and enrollment stay as they are if the LMS fails. Automatic retries never resend
        an enrollment the LMS may already have; those wait for a check in the LMS.{" "}
        <Link to="/admin/lms" className="font-medium text-primary hover:underline">
          LMS integration
        </Link>
      </p>
      <ConfirmDialog
        open={verify}
        onOpenChange={setVerify}
        title="Check the LMS before retrying"
        description={LMS_VERIFY_MESSAGE}
        confirmLabel="Not enrolled in the LMS — retry"
        destructive
        onConfirm={async () => {
          await onRetry(true);
          setVerify(false);
        }}
      />
    </DataCard>
  );
}
