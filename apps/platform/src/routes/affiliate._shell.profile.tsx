import { createFileRoute } from "@tanstack/react-router";
import { ProfilePage } from "@/components/affiliate/profile/ProfilePage";

export const Route = createFileRoute("/affiliate/_shell/profile")({
  head: () => ({
    meta: [
      { title: "Profile — TST Affiliate Partner Portal" },
      { name: "description", content: "Manage your personal, affiliate and payment details." },
    ],
  }),
  component: ProfilePage,
});
