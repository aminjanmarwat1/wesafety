import { useState } from "react";
import { Loader2, Users } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useGroupsList } from "@/hooks/useStudents";

const NO_GROUP = "__none";

interface AssignGroupModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  studentIds: string[];
  studentNames?: string[];
  /** Group code, or null to remove from every group. Rejects to keep the dialog open. */
  onAssign: (groupId: string | null) => Promise<void> | void;
}

export function AssignGroupModal({
  open,
  onOpenChange,
  studentIds,
  studentNames,
  onAssign,
}: AssignGroupModalProps) {
  const groups = useGroupsList();
  const [selectedGroup, setSelectedGroup] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const value = selectedGroup || groups.data?.items[0]?.id || NO_GROUP;

  async function handleConfirm() {
    setBusy(true);
    try {
      await onAssign(value === NO_GROUP ? null : value);
      onOpenChange(false);
    } catch {
      // The caller shows the error; stay open so the user can retry.
    } finally {
      setBusy(false);
    }
  }

  const isBulk = studentIds.length > 1;

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <span className="grid size-8 place-items-center rounded-lg bg-primary-soft text-primary">
              <Users className="size-4" />
            </span>
            <DialogTitle className="text-base font-semibold">
              {isBulk ? `Assign ${studentIds.length} Students to Group` : "Assign Student to Group"}
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs text-muted-foreground pt-1">
            {isBulk ? (
              <>
                Move selected students into a cohort for centralized training, batch communication,
                and course progress tracking.
              </>
            ) : (
              <>
                Select the cohort or intake group for{" "}
                <strong className="text-foreground">{studentNames?.[0] || studentIds[0]}</strong>.
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <label htmlFor="assign-group-select" className="text-xs font-medium text-foreground">
            Select Target Group
          </label>
          <Select value={value} onValueChange={setSelectedGroup} disabled={groups.loading}>
            <SelectTrigger id="assign-group-select" className="h-10 w-full text-sm">
              <SelectValue placeholder={groups.loading ? "Loading groups…" : "Choose a group"} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_GROUP}>No group (remove from groups)</SelectItem>
              {groups.data?.items.map((group) => (
                <SelectItem key={group.id} value={group.id}>
                  {group.name} ({group.memberCount} students)
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <DialogFooter className="mt-4 gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            className="h-9"
            disabled={busy}
          >
            Cancel
          </Button>
          <Button size="sm" onClick={() => void handleConfirm()} className="h-9" disabled={busy}>
            {busy ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : null}
            Assign Group
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
