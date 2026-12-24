import { createFileRoute } from "@tanstack/react-router";
import { AnnouncementsPage } from "@/components/announcements/AnnouncementsPage";
export const Route = createFileRoute("/sales-agent/_shell/announcements")({
  component: AnnouncementsPage,
});
