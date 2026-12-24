import { createFileRoute } from "@tanstack/react-router";
import { ProfilePage } from "@/components/student/profile/ProfilePage";

export const Route = createFileRoute("/student/_shell/profile")({
  head: () => ({ meta: [{ title: "My Profile — TST Learner Portal" }] }),
  component: ProfilePage,
});
