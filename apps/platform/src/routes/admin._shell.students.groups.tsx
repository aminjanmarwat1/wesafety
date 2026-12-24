import { createFileRoute } from "@tanstack/react-router";
import { StudentGroupsPage } from "@/components/admin/students/StudentGroupsPage";

export const Route = createFileRoute("/admin/_shell/students/groups")({
  head: () => ({ meta: [{ title: "Student Groups — TST Partner Admin" }] }),
  component: StudentGroupsPage,
});
