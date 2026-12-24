/** Course categories (/api/course-categories). Names are unique; courses link by id. */

import { http } from "./client";
import type { ApiCoverTone } from "./courses";

export interface ApiCourseCategory {
  id: number;
  name: string;
  slug: string;
  description: string;
  color: ApiCoverTone;
  status: "active" | "inactive";
  sortOrder: number;
  courseCount: number;
  activeCourseCount: number;
  studentCount: number;
  enrollmentCount: number;
  revenue: number;
  createdAt: string;
  updatedAt: string;
}

export interface CourseCategoryPayload {
  name?: string;
  description?: string;
  color?: ApiCoverTone;
  status?: "active" | "inactive";
  sortOrder?: number;
}

const path = (id: number | string) => `/api/course-categories/${encodeURIComponent(String(id))}`;

export const courseCategoriesApi = {
  list: () => http.get<ApiCourseCategory[]>("/api/course-categories"),

  create: (body: CourseCategoryPayload) =>
    http.post<ApiCourseCategory>("/api/course-categories", body),

  update: (id: number | string, body: CourseCategoryPayload) =>
    http.put<ApiCourseCategory>(path(id), body),

  /** A category with courses needs `moveTo`: its courses move there first. */
  remove: (id: number | string, moveTo?: number | string | null) =>
    http.delete<{ id: number; deleted: true; moved: number }>(
      moveTo ? `${path(id)}?move_to=${encodeURIComponent(String(moveTo))}` : path(id),
    ),
};
