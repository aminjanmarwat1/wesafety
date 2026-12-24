import { Link } from "@tanstack/react-router";
import { ArrowLeft, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { EmptyState, ErrorState } from "@/components/common/states";
import { useStudentProfile } from "@/hooks/useAdminStudents";
import { fullName, studentToInput } from "@/services/adminStudentsApi";
import { StudentForm } from "./StudentForm";
import { useBreadcrumbLabel } from "../breadcrumbContext";

export function AddStudentPage() {
  return (
    <PageContainer>
      <PageHeader
        title="Add student"
        description="Create a learner profile, place them in a group and enroll them in courses."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link to="/admin/students">
              <ArrowLeft className="size-4" />
              All students
            </Link>
          </Button>
        }
      />
      <StudentForm mode="create" />
    </PageContainer>
  );
}

export function StudentNotFound({ id }: { id: string }) {
  return (
    <div className="rounded-xl border border-border bg-card py-6 shadow-card">
      <EmptyState
        icon={<UserX className="size-5" />}
        title="Student not found"
        description={`There's no student with ID ${id}. They may have been deleted.`}
        action={
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/students">Back to all students</Link>
          </Button>
        }
      />
    </div>
  );
}

export function EditStudentPage({ id }: { id: string }) {
  const profile = useStudentProfile(id);
  const student = profile.data?.student;
  useBreadcrumbLabel(id, student ? fullName(student) : undefined);

  return (
    <PageContainer>
      <PageHeader
        title={student ? `Edit ${fullName(student)}` : "Edit student"}
        description={
          student ? `${student.id} · Update profile, contact and account details.` : undefined
        }
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link to="/admin/students/$id" params={{ id }}>
              <ArrowLeft className="size-4" />
              Back to profile
            </Link>
          </Button>
        }
      />
      {profile.loading ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_260px]" aria-busy="true">
          <div className="space-y-5">
            {[0, 1, 2].map((key) => (
              <Skeleton key={key} className="h-56 rounded-xl" />
            ))}
          </div>
          <Skeleton className="h-72 rounded-xl" />
        </div>
      ) : profile.error ? (
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <ErrorState onRetry={profile.refetch} />
        </div>
      ) : !student ? (
        <StudentNotFound id={id} />
      ) : (
        <StudentForm
          key={student.id}
          mode="edit"
          studentId={student.id}
          initial={studentToInput(student)}
          existingEnrollments={student.enrollments}
        />
      )}
    </PageContainer>
  );
}
