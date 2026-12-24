import { createFileRoute } from "@tanstack/react-router";
import { AnnouncementsPage } from "@/components/announcements/AnnouncementsPage";

export const Route = createFileRoute("/admin/_shell/announcements/")({
  head: () => ({ meta: [{ title: "Announcements — TST Partner Admin" }] }),
  component: AnnouncementsRoute,
});

function AnnouncementsRoute() {
  return <AnnouncementsPage manage />;
}
