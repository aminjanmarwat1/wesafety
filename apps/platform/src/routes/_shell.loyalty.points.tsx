import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/_shell/loyalty/points")({
  component: () => <Outlet />,
});
