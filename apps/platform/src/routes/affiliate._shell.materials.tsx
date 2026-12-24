import { createFileRoute } from "@tanstack/react-router";
import { MaterialsPage } from "@/components/materials/MaterialsPage";
export const Route = createFileRoute("/affiliate/_shell/materials")({
  head: () => ({ meta: [{ title: "Marketing materials — TST Partner" }] }),
  component: MaterialsPage,
});
