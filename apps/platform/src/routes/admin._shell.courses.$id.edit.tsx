import { createFileRoute } from "@tanstack/react-router";
import { EditCoursePage } from "@/components/admin/courses/CourseFormPages";

export const Route = createFileRoute("/admin/_shell/courses/$id/edit")({
  head: () => ({ meta: [{ title: "Edit Course — TST Partner Admin" }] }),
  component: EditCourseRoute,
});

function EditCourseRoute() {
  const { id } = Route.useParams();
  return <EditCoursePage id={id} />;
}
