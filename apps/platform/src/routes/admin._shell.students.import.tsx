import { createFileRoute } from "@tanstack/react-router";
import { ImportStudentsPage } from "@/components/admin/students/ImportStudentsPage";

export const Route = createFileRoute("/admin/_shell/students/import")({
  head: () => ({ meta: [{ title: "Import Students — TST Partner Admin" }] }),
  component: ImportStudentsPage,
});
