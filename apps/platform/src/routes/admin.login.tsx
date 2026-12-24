import { createFileRoute, redirect } from "@tanstack/react-router";
 
/** Redirect /admin/login to /admin */
export const Route = createFileRoute("/admin/login")({
  beforeLoad: () => {
    throw redirect({ to: "/admin", replace: true });
  },
  component: () => null,
});
