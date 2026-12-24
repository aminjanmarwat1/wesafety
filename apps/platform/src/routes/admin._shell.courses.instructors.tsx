import { createFileRoute } from "@tanstack/react-router";
import { InstructorsPage } from "@/components/admin/courses/InstructorsPage";

export const Route = createFileRoute("/admin/_shell/courses/instructors")({
  head: () => ({ meta: [{ title: "Instructors — TST Partner Admin" }] }),
  component: InstructorsPage,
});
