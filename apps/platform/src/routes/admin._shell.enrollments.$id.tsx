import { createFileRoute } from "@tanstack/react-router";
import { EnrollmentDetailPage } from "@/components/admin/enrollments/EnrollmentDetailPage";

export const Route = createFileRoute("/admin/_shell/enrollments/$id")({
  head: ({ params }) => ({ meta: [{ title: `${params.id} — Enrollments — TST Partner Admin` }] }),
  component: EnrollmentDetailRoute,
});

function EnrollmentDetailRoute() {
  const { id } = Route.useParams();
  return <EnrollmentDetailPage id={id} />;
}
