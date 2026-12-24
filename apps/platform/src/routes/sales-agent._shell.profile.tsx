import { createFileRoute } from "@tanstack/react-router";
import { ProfilePage } from "@/components/sales-agent/profile/ProfilePage";

export const Route = createFileRoute("/sales-agent/_shell/profile")({
  head: () => ({
    meta: [
      { title: "Profile — TST Sales Agent Portal" },
      { name: "description", content: "Your details, sales record and account security." },
    ],
  }),
  component: ProfilePage,
});
