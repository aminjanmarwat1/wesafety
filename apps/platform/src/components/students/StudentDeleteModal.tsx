import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { Student } from "@/data/students";

interface StudentDeleteModalProps {
  student: Student | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (studentId: string) => void;
}

/** Deleting archives the student (soft delete) — linked records are never destroyed. */
export function StudentDeleteModal({
  student,
  open,
  onOpenChange,
  onConfirm,
}: StudentDeleteModalProps) {
  if (!student) return null;

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg font-semibold text-destructive">
            Delete Student Record
          </AlertDialogTitle>
          <AlertDialogDescription className="text-sm text-muted-foreground">
            <strong className="text-foreground">{student.name}</strong> ({student.id}) will be
            archived and lose access to the learner portal. Their orders, payments, enrollments,
            certificates and history are kept for your records.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="mt-4 gap-2">
          <AlertDialogCancel className="h-9">Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => onConfirm(student.id)}
            className="h-9 bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            Delete Student
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
