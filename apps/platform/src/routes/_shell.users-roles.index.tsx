import { createFileRoute, redirect } from "@tanstack/react-router";

// Staff accounts and roles are managed on Team (Team members + Roles & permissions). Learners,
// affiliates and sales agents have their own pages. Old links land on Team.
export const Route = createFileRoute("/_shell/users-roles/")({
  beforeLoad: () => {
    throw redirect({ to: "/admin/team", replace: true });
  },
});
