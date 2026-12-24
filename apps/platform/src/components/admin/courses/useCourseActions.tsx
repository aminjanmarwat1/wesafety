import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { useCourseMutations } from "@/hooks/useAdminCourses";
import { formatNumber } from "@/lib/format";
import { ConfirmDialog } from "../common/ConfirmDialog";
import type { CourseRowAction } from "./courseMeta";
import type { CourseStatus } from "./courseTypes";

export interface CourseActionTarget {
  id: string;
  title: string;
  status: CourseStatus;
  students: number;
  enrollments: number;
}

type Pending = {
  action: "deactivate" | "archive" | "delete" | "cantDelete";
  course: CourseActionTarget;
};

/**
 * Duplicate / activate / deactivate / archive / delete with the right confirmations.
 * Shared by the courses table and the course profile so both behave identically.
 * The API enforces the status rules and permissions; this only asks for confirmation.
 */
export function useCourseActions({ onDeleted }: { onDeleted?: () => void } = {}) {
  const navigate = useNavigate();
  const { duplicate, setStatus, remove } = useCourseMutations();
  const [pending, setPending] = useState<Pending | null>(null);

  async function changeStatus(course: CourseActionTarget, status: CourseStatus) {
    try {
      await setStatus(course.id, status);
      const verb = {
        active: "is now active",
        inactive: "deactivated",
        draft: "moved to drafts",
        archived: "archived",
      }[status];
      toast.success(`${course.title} ${verb}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't update the course.", {
        action: {
          label: "Edit course",
          onClick: () =>
            void navigate({ to: "/admin/courses/$id/edit", params: { id: course.id } }),
        },
      });
      throw error;
    }
  }

  async function run(action: CourseRowAction, course: CourseActionTarget) {
    if (action === "duplicate") {
      try {
        const copy = await duplicate(course.id);
        toast.success(`Created "${copy.title}" as a draft.`, {
          action: {
            label: "Edit copy",
            onClick: () =>
              void navigate({ to: "/admin/courses/$id/edit", params: { id: copy.id } }),
          },
        });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Couldn't duplicate the course.");
      }
    } else if (action === "activate") {
      await changeStatus(course, "active").catch(() => {});
    } else if (action === "delete") {
      if (course.enrollments > 0 && course.status === "archived") {
        toast.info(
          `${course.title} can't be deleted because students have enrolled in it. It's already archived, so it's hidden from the catalog.`,
        );
        return;
      }
      setPending({ action: course.enrollments > 0 ? "cantDelete" : "delete", course });
    } else {
      setPending({ action, course });
    }
  }

  const course = pending?.course;
  const dialogs = (
    <>
      <ConfirmDialog
        open={pending?.action === "deactivate"}
        onOpenChange={(open) => !open && setPending(null)}
        title={`Deactivate ${course?.title}?`}
        description={
          course && course.students > 0
            ? `New enrollments stop and it's hidden from the catalog. The ${formatNumber(course.students)} students already enrolled keep their access.`
            : "New enrollments stop and it's hidden from the catalog. You can activate it again at any time."
        }
        confirmLabel="Deactivate"
        onConfirm={() => changeStatus(pending!.course, "inactive")}
      />
      <ConfirmDialog
        open={pending?.action === "archive"}
        onOpenChange={(open) => !open && setPending(null)}
        title={`Archive ${course?.title}?`}
        description="Archived courses are hidden from the catalog and can't take new enrollments. Student records and certificates are kept, and you can activate it again later."
        confirmLabel="Archive course"
        onConfirm={() => changeStatus(pending!.course, "archived")}
      />
      <ConfirmDialog
        open={pending?.action === "delete"}
        onOpenChange={(open) => !open && setPending(null)}
        destructive
        title={`Delete ${course?.title}?`}
        description="This course has no enrollments. It will be removed permanently."
        confirmLabel="Delete course"
        onConfirm={async () => {
          try {
            await remove(pending!.course.id);
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Couldn't delete the course.");
            throw error;
          }
          toast.success(`${pending!.course.title} deleted.`);
          onDeleted?.();
        }}
      />
      <ConfirmDialog
        open={pending?.action === "cantDelete"}
        onOpenChange={(open) => !open && setPending(null)}
        title="This course can't be deleted"
        description={`${course?.title} has ${formatNumber(course?.enrollments ?? 0)} ${course?.enrollments === 1 ? "enrollment" : "enrollments"}. Deleting it would break student records, so archive it instead — it disappears from the catalog but history is kept.`}
        confirmLabel="Archive instead"
        onConfirm={() => changeStatus(pending!.course, "archived")}
      />
    </>
  );

  return { run, dialogs };
}
