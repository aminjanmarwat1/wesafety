import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/_shell/affiliates")({
  component: () => <Outlet />,
});
