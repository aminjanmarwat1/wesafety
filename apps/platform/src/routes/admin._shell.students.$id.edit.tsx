import { createFileRoute } from "@tanstack/react-router";
import { EditStudentPage } from "@/components/admin/students/StudentFormPages";

export const Route = createFileRoute("/admin/_shell/students/$id/edit")({
  head: ({ params }) => ({ meta: [{ title: `Edit ${params.id} — TST Partner Admin` }] }),
  component: EditStudentRoute,
});

function EditStudentRoute() {
  const { id } = Route.useParams();
  return <EditStudentPage id={id} />;
}
