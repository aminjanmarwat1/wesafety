import { createFileRoute, Outlet } from "@tanstack/react-router";
import { currentRole } from "@/lib/portalAuth";
import { openCentralDashboard } from "@/lib/superAdminAuth";

/**
 * /dashboard is the WeSafety Central Platform for the Super Admin. The unified server serves it on a real
 * page load; if the Super Admin ever reaches this route by a client-side navigation, hand over to that
 * server instead of rendering this app's own (old) dashboard. (Role is read only to choose the screen;
 * the server authorizes the shell and the API authorizes every call.)
 */
export const Route = createFileRoute("/_shell/dashboard")({
  beforeLoad: async () => {
    if (typeof window !== "undefined" && currentRole() === "superAdmin" && openCentralDashboard(true)) {
      await new Promise<never>(() => {});
    }
  },
  component: () => <Outlet />,
});
