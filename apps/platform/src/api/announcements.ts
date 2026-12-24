import { http } from "./client";

export interface Announcement {
  id: string;
  title: string;
  body: string;
  audience: "all" | "admin" | "sales_agent" | "affiliate" | "student";
  status: "draft" | "published" | "archived";
  publishedAt: string | null;
  updatedAt: string;
}
export type AnnouncementInput = Pick<Announcement, "title" | "body" | "audience" | "status">;
export interface AnnouncementList {
  items: Announcement[];
  total: number;
  page: number;
  totalPages: number;
  canCreate: boolean;
  canEdit: boolean;
}
export const announcementsApi = {
  list: (manage: boolean, search: string, page: number) =>
    http.get<AnnouncementList>("/api/announcements", { manage: manage ? 1 : 0, search, page }),
  create: (body: AnnouncementInput) => http.post<Announcement>("/api/announcements", body),
  update: (id: string, body: AnnouncementInput) =>
    http.put<Announcement>(`/api/announcements/${encodeURIComponent(id)}`, body),
};
