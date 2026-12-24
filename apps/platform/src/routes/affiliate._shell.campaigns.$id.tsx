import { createFileRoute, redirect } from "@tanstack/react-router";

// Legacy detail links land on the owner-scoped campaign management page.
export const Route = createFileRoute("/affiliate/_shell/campaigns/$id")({
  beforeLoad: () => {
    throw redirect({ to: "/affiliate/campaigns", replace: true });
  },
});
