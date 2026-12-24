import { createFileRoute, redirect } from "@tanstack/react-router";
import { SecureAdminLogin } from "@/components/auth/SecureAdminLogin";
import { currentRole, homeOf } from "@/lib/portalAuth";
import { openCentralDashboard } from "@/lib/superAdminAuth";

/**
 * Admin portal sign-in and entrypoint (`/admin`).
 * If already authenticated, redirect to the authorized landing dashboard;
 * otherwise render the admin sign-in form.
 */
export const Route = createFileRoute("/admin/")({
  beforeLoad: async () => {
    const role = currentRole();
    if (role === "superAdmin") {
      if (openCentralDashboard(true)) await new Promise<never>(() => {}); // leaving for the WeSafety shell
      throw redirect({ to: "/dashboard" });
    }
    if (role === "admin") {
      // Admin portal start page, limited to what this role may open (Phase 1.3.1).
      throw redirect({ to: homeOf("admin") as "/" });
    }
    if (role) {
      throw redirect({ to: homeOf(role) as "/" });
    }
  },
  head: () => ({
    meta: [
      { title: "Admin Sign In — TST Partner Platform" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: SecureAdminLogin,
});
