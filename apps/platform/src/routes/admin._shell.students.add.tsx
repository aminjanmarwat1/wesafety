import { createFileRoute } from "@tanstack/react-router";
import { AddStudentPage } from "@/components/admin/students/StudentFormPages";

export const Route = createFileRoute("/admin/_shell/students/add")({
  head: () => ({ meta: [{ title: "Add Student — TST Partner Admin" }] }),
  component: AddStudentPage,
});
