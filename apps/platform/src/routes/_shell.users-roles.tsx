import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/_shell/users-roles")({
  component: () => <Outlet />,
});
