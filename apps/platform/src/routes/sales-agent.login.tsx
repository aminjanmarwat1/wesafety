import { createFileRoute, redirect } from "@tanstack/react-router";

/** Retired role-specific sign-in. Everyone except Super Admin now signs in at /login. */
export const Route = createFileRoute("/sales-agent/login")({
  beforeLoad: () => {
    throw redirect({ to: "/login", replace: true });
  },
  component: () => null,
});
