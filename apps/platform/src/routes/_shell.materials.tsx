import { createFileRoute } from "@tanstack/react-router";
import { MaterialsPage } from "@/components/materials/MaterialsPage";
export const Route = createFileRoute("/_shell/materials")({
  head: () => ({ meta: [{ title: "Marketing materials — TST Platform" }] }),
  component: () => <MaterialsPage manage />,
});
