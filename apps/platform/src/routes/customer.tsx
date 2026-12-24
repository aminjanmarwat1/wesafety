import { createFileRoute, redirect } from "@tanstack/react-router";
import { currentRole, homeOf } from "@/lib/portalAuth";

/**
 * Customer portal entry point (`/customer`).
 * Routes authenticated learners to their dashboard; unauthenticated users to /login.
 */
export const Route = createFileRoute("/customer")({
  beforeLoad: () => {
    const role = currentRole();
    if (!role) {
      throw redirect({ to: "/login" });
    }
    if (role === "student") {
      throw redirect({ to: "/student/dashboard" });
    }
    throw redirect({ to: homeOf(role) as "/" });
  },
  component: () => null,
});
