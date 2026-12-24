import { useEffect, useState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useStudentGroups, useStudentMutations, useStudentOptions } from "@/hooks/useAdminStudents";
import { FieldError } from "@/services/adminStudentsApi";

const NO_GROUP = "__none";

function InlineError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="flex items-center gap-1.5 text-xs font-medium text-destructive">
      <AlertCircle className="size-3.5 shrink-0" />
      {message}
    </p>
  );
}

/** Enroll one student on a course intake. */
export function EnrollDialog({
  student,
  onOpenChange,
}: {
  student: { id: string; name: string } | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { enroll } = useStudentMutations();
  const { publishedCourses, openIntakes, courseTitle } = useStudentOptions();
  const firstIntake = openIntakes[0]?.id ?? "";
  const [courseId, setCourseId] = useState("");
  const [intake, setIntake] = useState(firstIntake);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (student) {
      setCourseId("");
      setIntake(firstIntake);
      setError(null);
    }
  }, [student, firstIntake]);

  async function submit() {
    if (!student) return;
    if (!courseId) {
      setError("Choose a course.");
      return;
    }
    setBusy(true);
    try {
      await enroll(student.id, courseId, intake);
      toast.success(`${student.name} is enrolled in ${courseTitle(courseId)}.`);
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof FieldError || err instanceof Error
          ? err.message
          : "Couldn't enroll the student.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={student !== null} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="rounded-xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Enroll {student?.name}</DialogTitle>
          <DialogDescription>Admin enrollments are approved immediately.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="enroll-course">Course</Label>
            <Select
              value={courseId}
              onValueChange={(value) => {
                setCourseId(value);
                setError(null);
              }}
            >
              <SelectTrigger id="enroll-course" className="h-10" aria-invalid={Boolean(error)}>
                <SelectValue placeholder="Select a course" />
              </SelectTrigger>
              <SelectContent>
                {publishedCourses.map((course) => (
                  <SelectItem key={course.id} value={course.id}>
                    {course.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <InlineError message={error} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="enroll-intake">Intake</Label>
            <Select value={intake} onValueChange={setIntake}>
              <SelectTrigger id="enroll-intake" className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {openIntakes.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Enroll student
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Assign one or many students to a group (or remove them from their group). */
export function AssignGroupDialog({
  target,
  onOpenChange,
  onDone,
}: {
  /** `currentGroupId` pre-selects the group when a single student is edited. */
  target: { ids: string[]; label: string; currentGroupId: string | null } | null;
  onOpenChange: (open: boolean) => void;
  onDone?: () => void;
}) {
  const { assignGroup } = useStudentMutations();
  const groups = useStudentGroups();
  const [groupId, setGroupId] = useState(NO_GROUP);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (target) setGroupId(target.currentGroupId ?? NO_GROUP);
  }, [target]);

  async function submit() {
    if (!target) return;
    setBusy(true);
    try {
      const next = groupId === NO_GROUP ? null : groupId;
      await assignGroup(target.ids, next);
      const name = groups.data?.find((group) => group.id === next)?.name;
      toast.success(
        name ? `${target.label} moved to ${name}.` : `${target.label} removed from their group.`,
      );
      onDone?.();
      onOpenChange(false);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Couldn't update the group. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={target !== null} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="rounded-xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Assign group</DialogTitle>
          <DialogDescription>Choose a group for {target?.label}.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="assign-group">Group</Label>
          <Select value={groupId} onValueChange={setGroupId} disabled={groups.loading}>
            <SelectTrigger id="assign-group" className="h-10">
              <SelectValue placeholder={groups.loading ? "Loading groups…" : "Select a group"} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_GROUP}>No group</SelectItem>
              {groups.data?.map((group) => (
                <SelectItem key={group.id} value={group.id}>
                  {group.name} ({group.memberCount})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy || groups.loading}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Save group
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
