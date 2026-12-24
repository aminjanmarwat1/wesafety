import { Link } from "@tanstack/react-router";
import { ArrowLeft, BookX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { EmptyState, ErrorState } from "@/components/common/states";
import { useCourseProfile } from "@/hooks/useAdminCourses";
import { courseToInput } from "./courseTypes";
import { CourseForm } from "./CourseForm";
import { useBreadcrumbLabel } from "../breadcrumbContext";

export function AddCoursePage() {
  return (
    <PageContainer>
      <PageHeader
        title="Add course"
        description="Set up the catalog listing, pricing and availability. Lessons and content come later."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link to="/admin/courses">
              <ArrowLeft className="size-4" />
              All courses
            </Link>
          </Button>
        }
      />
      <CourseForm mode="create" />
    </PageContainer>
  );
}

export function CourseNotFound({ id }: { id: string }) {
  return (
    <div className="rounded-xl border border-border bg-card py-6 shadow-card">
      <EmptyState
        icon={<BookX className="size-5" />}
        title="Course not found"
        description={`There's no course with the ID "${id}". It may have been deleted.`}
        action={
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/courses">Back to all courses</Link>
          </Button>
        }
      />
    </div>
  );
}

export function EditCoursePage({ id }: { id: string }) {
  const profile = useCourseProfile(id);
  const course = profile.data?.course;
  useBreadcrumbLabel(id, course?.title);

  return (
    <PageContainer>
      <PageHeader
        title={course ? `Edit ${course.title}` : "Edit course"}
        description={
          course ? `${course.code} · Update the listing, pricing and status.` : undefined
        }
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link to="/admin/courses/$id" params={{ id }}>
              <ArrowLeft className="size-4" />
              Back to course
            </Link>
          </Button>
        }
      />
      {profile.loading ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_280px]" aria-busy="true">
          <div className="space-y-5">
            {[0, 1, 2].map((key) => (
              <Skeleton key={key} className="h-56 rounded-xl" />
            ))}
          </div>
          <Skeleton className="h-96 rounded-xl" />
        </div>
      ) : profile.error ? (
        <div className="rounded-xl border border-border bg-card py-6 shadow-card">
          <ErrorState onRetry={profile.refetch} />
        </div>
      ) : !course ? (
        <CourseNotFound id={id} />
      ) : (
        <CourseForm
          key={course.id}
          mode="edit"
          courseId={course.id}
          initial={courseToInput(course)}
          affiliateCommission={course.affiliateCommission}
        />
      )}
    </PageContainer>
  );
}
