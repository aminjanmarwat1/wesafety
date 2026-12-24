/**
 * Course catalogue (/api/courses) — the single source of course data. Courses are referenced
 * by their database id; the code is a protected identifier the API never lets you change.
 * Statuses: draft → active ⇄ inactive, any → archived (history kept).
 */

import { http } from "./client";

export type ApiCourseStatus = "draft" | "active" | "inactive" | "archived";
export type ApiCourseLevel = "beginner" | "intermediate" | "advanced" | "all_levels";
export type ApiDeliveryMode = "online" | "live_virtual" | "classroom" | "blended";
export type ApiDurationUnit = "hours" | "days" | "weeks" | "months";
export type ApiCoverTone = "blue" | "emerald" | "amber" | "violet" | "rose" | "cyan" | "slate";

export interface ApiCourseModule {
  title: string;
  durationHours: number;
  topicsCount: number;
}

export interface ApiCourse {
  id: number;
  uuid: string;
  code: string;
  slug: string;
  title: string;
  shortTitle: string;
  shortDescription: string;
  description: string;
  learningOutcomes: string[];
  modules: ApiCourseModule[];
  categoryId: number | null;
  category: { id: number; name: string; color: ApiCoverTone } | null;
  instructorId: number | null;
  instructor: { id: number; name: string; title: string; bio: string; email: string } | null;
  level: ApiCourseLevel;
  deliveryMode: ApiDeliveryMode;
  language: string;
  durationValue: number | null;
  durationUnit: ApiDurationUnit;
  durationHours: number | null;
  awardingBody: string;
  certificate: boolean;
  /** Open intakes, "YYYY-MM". */
  intakes: string[];
  price: number;
  salePrice: number | null;
  effectivePrice: number;
  currency: string;
  installments: boolean;
  /** Affiliate commission %, set by a Super Admin. */
  commissionRate: number;
  loyaltyPoints: number | null;
  status: ApiCourseStatus;
  featured: boolean;
  coverTone: ApiCoverTone;
  /** Signed-in-only file URL, or null when the course uses a cover colour. */
  imageUrl: string | null;
  sortOrder: number;
  enrollmentsCount: number;
  studentsCount: number;
  revenue: number;
  publishedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CourseStats {
  total: number;
  active: number;
  draft: number;
  inactive: number;
  archived: number;
  featured: number;
  enrollments: number;
  revenue: number;
  averageCommission: number;
  maxCommission: number;
}

export interface CourseList {
  items: ApiCourse[];
  pagination: { page: number; perPage: number; total: number; totalPages: number };
  stats: CourseStats;
}

export type CourseSort =
  | "title"
  | "code"
  | "price"
  | "students"
  | "enrollments"
  | "revenue"
  | "commission"
  | "status"
  | "created"
  | "updated"
  | "sort_order";

export interface CourseListParams {
  q?: string | undefined;
  status?: ApiCourseStatus | undefined;
  category?: string | undefined;
  instructor?: string | undefined;
  delivery_mode?: ApiDeliveryMode | undefined;
  level?: ApiCourseLevel | undefined;
  featured?: "1" | "0" | undefined;
  price_min?: number | undefined;
  price_max?: number | undefined;
  sort?: CourseSort | undefined;
  dir?: "asc" | "desc" | undefined;
  page?: number | undefined;
  per_page?: number | undefined;
}

export interface CourseDetail {
  course: ApiCourse;
  stats: {
    students: number;
    activeEnrollments: number;
    completed: number;
    totalEnrollments: number;
    completionRate: number;
    averageProgress: number;
    revenue: number;
  };
  enrollments: {
    id: string;
    status: "active" | "pending" | "completed" | "cancelled";
    progress: number;
    intake: string;
    enrolledAt: string;
    completedAt: string | null;
    cancelledAt: string | null;
    amount: number;
    student: { id: string; name: string; email: string; status: string; city: string };
  }[];
  sales: {
    months: { month: string; revenue: number; orders: number }[];
    orders: number;
    refunds: number;
    averageOrder: number;
  };
  affiliates: {
    name: string;
    clicks: number;
    signups: number;
    conversions: number;
    revenue: number;
    commission: number;
  }[];
  activity: {
    id: string;
    kind: "created" | "published" | "updated" | "enrollment" | "archived";
    text: string;
    at: string;
  }[];
}

/** Everything a form may send. PUT is partial: omitted fields keep their stored values. */
export interface CoursePayload {
  code?: string;
  title?: string;
  shortTitle?: string;
  shortDescription?: string;
  description?: string;
  learningOutcomes?: string[];
  modules?: ApiCourseModule[];
  categoryId?: number | null;
  instructorId?: number | null;
  level?: ApiCourseLevel;
  deliveryMode?: ApiDeliveryMode;
  language?: string;
  durationValue?: number | null;
  durationUnit?: ApiDurationUnit;
  durationHours?: number | null;
  awardingBody?: string;
  certificate?: boolean;
  intakes?: string[];
  price?: number | null;
  salePrice?: number | null;
  currency?: string;
  installments?: boolean;
  commissionRate?: number;
  loyaltyPoints?: number | null;
  status?: ApiCourseStatus;
  featured?: boolean;
  coverTone?: ApiCoverTone;
  sortOrder?: number;
}

const path = (id: number | string) => `/api/courses/${encodeURIComponent(String(id))}`;

export const coursesApi = {
  list: (params: CourseListParams = {}) => {
    const query: Record<string, string> = {};
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") query[key] = String(value);
    }
    return http.get<CourseList>("/api/courses", query);
  },

  get: (id: number | string) => http.get<CourseDetail>(path(id)),

  create: (body: CoursePayload) => http.post<ApiCourse>("/api/courses", body),

  update: (id: number | string, body: CoursePayload) => http.put<ApiCourse>(path(id), body),

  activate: (id: number | string) => http.post<ApiCourse>(`${path(id)}/activate`),

  deactivate: (id: number | string) => http.post<ApiCourse>(`${path(id)}/deactivate`),

  archive: (id: number | string) => http.post<ApiCourse>(`${path(id)}/archive`),

  /** Copies the catalogue details into a new draft. */
  duplicate: (id: number | string) => http.post<ApiCourse>(`${path(id)}/duplicate`),

  /** Only for courses nothing refers to; the API answers 409 for anything with history. */
  remove: (id: number | string) => http.delete<{ id: number; deleted: true }>(path(id)),

  /** `image` is a PNG/JPG/WebP data URL (≤ 2 MB); the API checks the actual contents. */
  uploadImage: (id: number | string, image: string) =>
    http.post<ApiCourse>(`${path(id)}/image`, { image }),

  removeImage: (id: number | string) => http.delete<ApiCourse>(`${path(id)}/image`),
};
