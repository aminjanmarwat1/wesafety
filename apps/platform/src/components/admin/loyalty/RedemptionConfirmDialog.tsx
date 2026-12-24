import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "../common/FormBits";
import { pts } from "./loyaltyMeta";

export interface RedemptionTarget {
  id: string;
  points: number;
  user: { name: string };
  reward: { name: string; fulfilment: "digital" | "physical" };
}

/** Confirmation (with an optional note) for approving or delivering a redemption. */
export function ConfirmNoteDialog({
  action,
  target,
  onClose,
  onConfirm,
}: {
  action: "approve" | "complete" | null;
  target: RedemptionTarget | null;
  onClose: () => void;
  onConfirm: (note: string) => Promise<void>;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = action && target ? `${action}-${target.id}` : null;
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  if (key !== openedFor) {
    setOpenedFor(key);
    setNote("");
    setError(null);
  }
  const physical = target?.reward.fulfilment === "physical";
  const copy =
    action === "approve"
      ? {
          title: physical ? "Approve for delivery?" : "Approve and issue the reward?",
          description: physical
            ? `${target?.reward.name} will be prepared and shipped to ${target?.user.name}. Mark it delivered once it arrives.`
            : `${target?.user.name} gets a code for ${target?.reward.name} straight away.`,
          confirm: physical ? "Approve" : "Approve & issue",
          label: "Note (optional)",
          placeholder: "e.g. Address confirmed by phone",
        }
      : {
          title: "Mark as delivered?",
          description: `Confirm ${target?.reward.name} has reached ${target?.user.name}. This completes the redemption.`,
          confirm: "Mark delivered",
          label: "Delivery note (optional)",
          placeholder: "e.g. TCS tracking 7712 4401",
        };

  async function submit() {
    setBusy(true);
    try {
      await onConfirm(note);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={key !== null} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="rounded-xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>
        {target ? (
          <dl className="space-y-1.5 rounded-lg border border-border bg-surface/60 px-3 py-2.5 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Redemption</dt>
              <dd className="font-mono text-xs font-semibold">{target.id}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Member</dt>
              <dd className="truncate font-medium">{target.user.name}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Reward</dt>
              <dd className="truncate text-right">{target.reward.name}</dd>
            </div>
            <div className="flex justify-between gap-3 border-t border-border pt-1.5">
              <dt className="text-muted-foreground">Points</dt>
              <dd className="tabular font-semibold">{pts(target.points)}</dd>
            </div>
          </dl>
        ) : null}
        <FormField id="rdm-note" label={copy.label} error={error ?? undefined}>
          <Textarea
            id="rdm-note"
            rows={2}
            maxLength={200}
            value={note}
            placeholder={copy.placeholder}
            onChange={(e) => {
              setNote(e.target.value);
              setError(null);
            }}
          />
        </FormField>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {copy.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
