import { createFileRoute } from "@tanstack/react-router";
import { AddCoursePage } from "@/components/admin/courses/CourseFormPages";

export const Route = createFileRoute("/admin/_shell/courses/add")({
  head: () => ({ meta: [{ title: "Add Course — TST Partner Admin" }] }),
  component: AddCoursePage,
});
