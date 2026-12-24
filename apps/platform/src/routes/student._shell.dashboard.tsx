import { createFileRoute } from "@tanstack/react-router";
import { StudentDashboardPage } from "@/components/student/dashboard/StudentDashboardPage";

export const Route = createFileRoute("/student/_shell/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — TST Learner Portal" }] }),
  component: StudentDashboardPage,
});
