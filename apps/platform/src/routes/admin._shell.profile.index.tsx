import { createFileRoute } from "@tanstack/react-router";
import { ProfilePage } from "@/components/admin/profile/ProfilePage";

export const Route = createFileRoute("/admin/_shell/profile/")({
  head: () => ({ meta: [{ title: "My profile — TST Partner Admin" }] }),
  component: ProfilePage,
});
