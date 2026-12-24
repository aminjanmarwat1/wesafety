import { createFileRoute } from "@tanstack/react-router";
import { CoursePlayerPage } from "@/components/student/player/CoursePlayerPage";

export const Route = createFileRoute("/student/_shell/courses/$courseId")({
  head: () => ({ meta: [{ title: "Course — TST Learner Portal" }] }),
  component: CourseRoute,
});

function CourseRoute() {
  const { courseId } = Route.useParams();
  return <CoursePlayerPage courseId={courseId} />;
}
