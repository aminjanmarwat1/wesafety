import { createFileRoute } from "@tanstack/react-router";
import { LmsIntegrationPage } from "@/components/admin/lms/LmsIntegrationPage";

export const Route = createFileRoute("/admin/_shell/lms")({
  head: () => ({ meta: [{ title: "LMS Integration — TST Partner Admin" }] }),
  component: () => <LmsIntegrationPage portal="admin" />,
});
