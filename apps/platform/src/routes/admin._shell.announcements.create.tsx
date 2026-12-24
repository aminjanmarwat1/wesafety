import { createFileRoute, redirect } from "@tanstack/react-router";

// Announcements aren't available yet — old links land on the Announcements page.
export const Route = createFileRoute("/admin/_shell/announcements/create")({
  beforeLoad: () => {
    throw redirect({ to: "/admin/announcements", replace: true });
  },
});
