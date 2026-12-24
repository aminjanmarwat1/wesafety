import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/api/client";
import type { Enquiry } from "@/api/enquiries";
import { useEnquiryActions } from "@/hooks/useEnquiries";

export interface StatusChange {
  enquiry: Pick<Enquiry, "id" | "number" | "name">;
  to: "closed" | "spam" | "new";
}

const COPY: Record<
  StatusChange["to"],
  {
    title: (n: string) => string;
    body: string;
    confirm: string;
    done: string;
    destructive: boolean;
    reason: boolean;
  }
> = {
  closed: {
    title: (n) => `Close ${n}?`,
    body: "Closing means no follow-up is needed and no CRM lead is created. It moves to the Closed list; you can reopen it later.",
    confirm: "Close enquiry",
    done: "closed",
    destructive: false,
    reason: true,
  },
  spam: {
    title: (n) => `Mark ${n} as spam?`,
    body: "Spam is kept out of the CRM and removed sooner under the retention policy. It moves to the Closed list; you can reopen it if this was a mistake.",
    confirm: "Mark as spam",
    done: "marked as spam",
    destructive: true,
    reason: true,
  },
  new: {
    title: (n) => `Reopen ${n}?`,
    body: "It returns to the Active list as unassigned, ready to be assigned or closed again.",
    confirm: "Reopen",
    done: "reopened",
    destructive: false,
    reason: false,
  },
};

/** Confirmation (with an optional reason) before closing, marking as spam or reopening an enquiry. */
export function EnquiryStatusDialog({
  change,
  onClose,
}: {
  change: StatusChange | null;
  onClose: () => void;
}) {
  return (
    <AlertDialog open={Boolean(change)} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent className="rounded-xl" data-testid="status-dialog">
        {change ? (
          <StatusBody key={`${change.enquiry.id}-${change.to}`} change={change} onClose={onClose} />
        ) : null}
      </AlertDialogContent>
    </AlertDialog>
  );
}

function StatusBody({ change, onClose }: { change: StatusChange; onClose: () => void }) {
  const { setStatus } = useEnquiryActions();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const copy = COPY[change.to];
  const busy = setStatus.isPending;

  async function confirm() {
    setError(null);
    try {
      await setStatus.mutateAsync({
        id: change.enquiry.id,
        status: change.to,
        reason: copy.reason ? reason : "",
      });
      toast.success(`${change.enquiry.number} ${copy.done}`);
      onClose();
    } catch (e) {
      setError(errorMessage(e, "Couldn't update the enquiry. Try again."));
    }
  }

  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>{copy.title(change.enquiry.number)}</AlertDialogTitle>
        <AlertDialogDescription asChild>
          <div className="text-sm text-muted-foreground">
            {change.enquiry.name ? (
              <p className="mb-1 font-medium text-foreground">{change.enquiry.name}</p>
            ) : null}
            <p>{copy.body}</p>
          </div>
        </AlertDialogDescription>
      </AlertDialogHeader>
      {copy.reason ? (
        <div className="space-y-1.5">
          <Label htmlFor="enquiry-status-reason">Reason (optional)</Label>
          <Textarea
            id="enquiry-status-reason"
            value={reason}
            maxLength={255}
            rows={2}
            placeholder={
              change.to === "spam"
                ? "e.g. Advertising, not a real enquiry"
                : "e.g. Answered by phone"
            }
            onChange={(e) => setReason(e.target.value)}
          />
          <p className="text-[11px] text-muted-foreground">
            Kept in the enquiry's history and the audit log. Don't add personal details.
          </p>
        </div>
      ) : null}
      {error ? (
        <p
          className="rounded-lg bg-destructive-soft px-3 py-2 text-sm text-destructive"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      <AlertDialogFooter className="gap-2">
        <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
        <Button
          variant={copy.destructive ? "destructive" : "default"}
          onClick={() => void confirm()}
          disabled={busy}
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          {copy.confirm}
        </Button>
      </AlertDialogFooter>
    </>
  );
}
