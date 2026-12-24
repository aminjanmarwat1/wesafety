import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/_shell/orders")({
  component: () => <Outlet />,
});
