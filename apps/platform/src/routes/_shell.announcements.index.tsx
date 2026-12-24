import { createFileRoute } from "@tanstack/react-router";
import { AnnouncementsPage as AnnouncementManager } from "@/components/announcements/AnnouncementsPage";

export const Route = createFileRoute("/_shell/announcements/")({
  head: () => ({ meta: [{ title: "Announcements — TST Platform" }] }),
  component: AnnouncementsPage,
});

function AnnouncementsPage() {
  return <AnnouncementManager manage />;
}
