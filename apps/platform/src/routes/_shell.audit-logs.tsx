import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/_shell/audit-logs")({
  component: () => <Outlet />,
});
