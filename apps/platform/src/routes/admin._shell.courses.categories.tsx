import { createFileRoute } from "@tanstack/react-router";
import { CourseCategoriesPage } from "@/components/admin/courses/CourseCategoriesPage";

export const Route = createFileRoute("/admin/_shell/courses/categories")({
  head: () => ({ meta: [{ title: "Course Categories — TST Partner Admin" }] }),
  component: CourseCategoriesPage,
});
