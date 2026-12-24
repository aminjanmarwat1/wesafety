import { createFileRoute, redirect } from "@tanstack/react-router";

/** Legacy route: redirect to /admin */
export const Route = createFileRoute("/secure-admin-login")({
  beforeLoad: () => {
    throw redirect({ to: "/admin", replace: true });
  },
  component: () => null,
});
