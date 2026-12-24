/** Course instructors / trainers (/api/course-instructors), linked to courses by id. */

import { http } from "./client";
import type { ApiCourseStatus } from "./courses";

export interface ApiCourseInstructor {
  id: number;
  name: string;
  title: string;
  email: string;
  bio: string;
  rating: number | null;
  status: "active" | "inactive";
  courseCount: number;
  activeCourseCount: number;
  studentCount: number;
  categories: string[];
  courses: { id: number; title: string; status: ApiCourseStatus }[];
  createdAt: string;
}

export interface CourseInstructorPayload {
  name?: string;
  title?: string;
  email?: string;
  bio?: string;
  rating?: number | null;
  status?: "active" | "inactive";
}

const path = (id: number | string) => `/api/course-instructors/${encodeURIComponent(String(id))}`;

export const courseInstructorsApi = {
  list: () => http.get<ApiCourseInstructor[]>("/api/course-instructors"),

  create: (body: CourseInstructorPayload) =>
    http.post<ApiCourseInstructor>("/api/course-instructors", body),

  update: (id: number | string, body: CourseInstructorPayload) =>
    http.put<ApiCourseInstructor>(path(id), body),

  /** Refused (409) while courses are still assigned to the instructor. */
  remove: (id: number | string) => http.delete<{ id: number; deleted: true }>(path(id)),
};
