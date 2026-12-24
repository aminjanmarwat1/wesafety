import { createFileRoute, redirect } from "@tanstack/react-router";
import { currentRole, homeOf } from "@/lib/portalAuth";

/**
 * Employee workspace entry point (`/workspace`).
 * Routes authorized employees and admins to their internal tool workspace;
 * unauthenticated visitors to /login; restricts customer accounts from employee tools.
 */
export const Route = createFileRoute("/workspace")({
  beforeLoad: () => {
    const role = currentRole();
    if (!role) {
      throw redirect({ to: "/login" });
    }
    if (role === "admin") {
      // Admin portal start page, limited to what this role may open (Phase 1.3.1).
      throw redirect({ to: homeOf("admin") as "/" });
    }
    if (role === "salesAgent") {
      throw redirect({ to: "/sales-agent/dashboard" });
    }
    if (role === "superAdmin") {
      throw redirect({ to: "/dashboard" });
    }
    if (role === "affiliate") {
      throw redirect({ to: "/affiliate/dashboard" });
    }
    // Customers (learners) do not have access to employee workspace; return to customer portal
    throw redirect({ to: "/student/dashboard" });
  },
  component: () => null,
});
