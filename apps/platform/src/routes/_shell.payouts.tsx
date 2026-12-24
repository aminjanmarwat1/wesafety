import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/_shell/payouts")({
  component: () => <Outlet />,
});
