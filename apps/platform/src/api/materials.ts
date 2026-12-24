import { http, download } from "./client";
export interface Material {
  id: string;
  title: string;
  description: string;
  status: "draft" | "published" | "archived";
  mime: string;
  sizeBytes: number;
  sha256: string;
  updatedAt: string;
}
export type MaterialInput = Pick<Material, "title" | "description" | "status"> & { file?: string };
export interface MaterialList {
  items: Material[];
  total: number;
  page: number;
  totalPages: number;
  canCreate: boolean;
  canEdit: boolean;
}
export const materialsApi = {
  list: (manage: boolean, search: string, page: number) =>
    http.get<MaterialList>("/api/materials", { manage: manage ? 1 : 0, search, page }),
  create: (body: MaterialInput) => http.post<Material>("/api/materials", body),
  update: (id: string, body: MaterialInput) =>
    http.put<Material>(`/api/materials/${encodeURIComponent(id)}`, body),
  download: (id: string, manage: boolean) =>
    download(`/api/materials/${encodeURIComponent(id)}/download`, { manage: manage ? 1 : 0 }),
};
