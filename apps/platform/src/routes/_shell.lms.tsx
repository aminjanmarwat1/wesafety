import { createFileRoute } from "@tanstack/react-router";
import { LmsIntegrationPage } from "@/components/admin/lms/LmsIntegrationPage";

export const Route = createFileRoute("/_shell/lms")({
  head: () => ({ meta: [{ title: "LMS Integration — TST Platform" }] }),
  component: () => <LmsIntegrationPage portal="sa" />,
});
