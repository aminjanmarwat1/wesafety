import { createFileRoute } from "@tanstack/react-router";
import { MaterialsPage } from "@/components/materials/MaterialsPage";

export const Route = createFileRoute("/admin/_shell/affiliates/materials")({
  head: () => ({ meta: [{ title: "Marketing materials — TST Partner Admin" }] }),
  component: MaterialsRoute,
});

function MaterialsRoute() {
  return <MaterialsPage manage />;
}
