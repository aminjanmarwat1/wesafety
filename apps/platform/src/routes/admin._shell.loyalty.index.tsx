import { createFileRoute, redirect } from "@tanstack/react-router";

// /admin/loyalty opens the points overview.
export const Route = createFileRoute("/admin/_shell/loyalty/")({
  beforeLoad: () => {
    throw redirect({ to: "/admin/loyalty/points", replace: true });
  },
});
