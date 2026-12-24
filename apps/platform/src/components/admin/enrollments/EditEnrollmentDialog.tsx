import { useState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "@/api/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useEnrollmentMutations, useEnrollmentOptions } from "@/hooks/useAdminEnrollments";
import { cn } from "@/lib/utils";
import { formatDay } from "../students/studentMeta";
import type { EnrollmentRow } from "./enrollmentTypes";

type Field = "startDate" | "expectedCompletionDate" | "intake" | "instructorId" | "progress" | "notes";
type Errors = Partial<Record<Field | "form", string | undefined>>;

const NONE = "__none__";
const day = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

function FieldMessage({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="flex items-center gap-1.5 text-xs font-medium text-destructive">
      <AlertCircle className="size-3.5 shrink-0" />
      {message}
    </p>
  );
}

/**
 * Edit an enrollment's schedule, intake, trainer, progress and notes. The student and course
 * can't be changed (cancel and enroll again instead); status changes have their own actions.
 */
export function EditEnrollmentDialog({
  enrollment,
  onClose,
}: {
  enrollment: EnrollmentRow | null;
  onClose: () => void;
}) {
  const options = useEnrollmentOptions(enrollment !== null);
  const { update } = useEnrollmentMutations();
  const [startDate, setStartDate] = useState("");
  const [expected, setExpected] = useState("");
  const [intake, setIntake] = useState("");
  const [instructorId, setInstructorId] = useState(NONE);
  const [progress, setProgress] = useState("0");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null>(null);

  // Fresh form every time the dialog opens for an enrollment.
  if ((enrollment?.id ?? null) !== openedFor) {
    setOpenedFor(enrollment?.id ?? null);
    if (enrollment) {
      setStartDate(day(enrollment.startedAt));
      setExpected(enrollment.expectedCompletionEstimated ? "" : day(enrollment.expectedCompletionAt));
      setIntake(enrollment.intake ?? "");
      setInstructorId(enrollment.instructorId ? String(enrollment.instructorId) : NONE);
      setProgress(String(enrollment.progress));
      setNotes(enrollment.notes);
      setErrors({});
    }
  }

  const progressEditable = enrollment?.status === "active" || enrollment?.status === "suspended";

  async function submit() {
    if (!enrollment) return;
    const next: Errors = {};
    const p = Number(progress);
    if (progressEditable && (!Number.isInteger(p) || p < 0 || p > 100))
      next.progress = "Enter a whole number from 0 to 100.";
    if (startDate && expected && expected < startDate)
      next.expectedCompletionDate = "The expected completion must be after the start date.";
    setErrors(next);
    if (Object.keys(next).length) return;

    setBusy(true);
    try {
      await update(enrollment.id, {
        startDate: startDate || null,
        expectedCompletionDate: expected || null,
        intake: intake || null,
        instructorId: instructorId === NONE ? null : Number(instructorId),
        notes: notes.trim(),
        ...(progressEditable ? { progress: p } : {}),
      });
      toast.success(`${enrollment.id} updated.`);
      onClose();
    } catch (error) {
      if (error instanceof ApiError && error.errors) {
        setErrors({ ...(error.errors as Errors), form: undefined });
      } else {
        setErrors({ form: error instanceof Error ? error.message : "Couldn't save the enrollment." });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={enrollment !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="rounded-xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit {enrollment?.id}</DialogTitle>
          <DialogDescription>
            {enrollment?.studentName} · {enrollment?.courseTitle}. To move the student to another
            course, cancel this enrollment and create a new one.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {errors.form ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive-soft px-3 py-2.5 text-sm font-medium text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              {errors.form}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ee-startDate">Start date</Label>
              <Input
                id="ee-startDate"
                type="date"
                value={startDate}
                min={day(enrollment?.enrolledAt ?? null)}
                onChange={(e) => setStartDate(e.target.value)}
                aria-invalid={Boolean(errors.startDate)}
                className={cn("h-10", errors.startDate && "border-destructive")}
              />
              <FieldMessage id="ee-startDate-error" message={errors.startDate} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ee-expectedCompletionDate">Expected completion</Label>
              <Input
                id="ee-expectedCompletionDate"
                type="date"
                value={expected}
                onChange={(e) => setExpected(e.target.value)}
                aria-invalid={Boolean(errors.expectedCompletionDate)}
                className={cn("h-10", errors.expectedCompletionDate && "border-destructive")}
              />
              {!expected && enrollment?.expectedCompletionEstimated && enrollment.expectedCompletionAt ? (
                <p className="text-xs text-muted-foreground">
                  Estimated {formatDay(enrollment.expectedCompletionAt)} from the course length.
                </p>
              ) : null}
              <FieldMessage id="ee-expected-error" message={errors.expectedCompletionDate} />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ee-intake">Intake</Label>
              <Select value={intake} onValueChange={(v) => v && setIntake(v)}>
                <SelectTrigger id="ee-intake" className="h-10">
                  <SelectValue placeholder="No intake" />
                </SelectTrigger>
                <SelectContent>
                  {(options.data?.intakes ?? []).map((i) => (
                    <SelectItem key={i.id} value={i.id}>
                      {i.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldMessage id="ee-intake-error" message={errors.intake} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ee-instructorId">Trainer</Label>
              <Select value={instructorId} onValueChange={(v) => v && setInstructorId(v)}>
                <SelectTrigger id="ee-instructorId" className="h-10">
                  <SelectValue placeholder={options.loading ? "Loading…" : "Unassigned"} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Unassigned</SelectItem>
                  {(options.data?.instructors ?? []).map((i) => (
                    <SelectItem key={i.id} value={String(i.id)}>
                      {i.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldMessage id="ee-instructor-error" message={errors.instructorId} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ee-progress">
              Staff-recorded progress (%) — not LMS learning progress
            </Label>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={Number(progress) || 0}
                onChange={(e) => setProgress(e.target.value)}
                disabled={!progressEditable}
                aria-label="Progress slider"
                className="h-2 flex-1 cursor-pointer appearance-none rounded-lg bg-muted accent-primary disabled:cursor-not-allowed disabled:opacity-50"
              />
              <Input
                id="ee-progress"
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                value={progress}
                onChange={(e) => setProgress(e.target.value)}
                disabled={!progressEditable}
                aria-invalid={Boolean(errors.progress)}
                className={cn("h-10 w-20", errors.progress && "border-destructive")}
              />
            </div>
            {!progressEditable && enrollment ? (
              <p className="text-xs text-muted-foreground">
                Progress is fixed on {enrollment.status} enrollments.
              </p>
            ) : null}
            <FieldMessage id="ee-progress-error" message={errors.progress} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ee-notes">Notes</Label>
            <Textarea
              id="ee-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Advisor notes, arrangements, follow-ups…"
              aria-invalid={Boolean(errors.notes)}
            />
            <FieldMessage id="ee-notes-error" message={errors.notes} />
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Save changes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
