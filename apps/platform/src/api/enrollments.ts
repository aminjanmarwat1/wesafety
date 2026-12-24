/**
 * Enrollments (/api/enrollments) — the link between a student and a course, and the single
 * source of enrollment data. The public id is the enrollment number (e.g. ENR-000123).
 * Lifecycle: pending → active → completed; active ⇄ suspended; pending/active/suspended →
 * cancelled; cancelled → active (reactivation). The API enforces every rule.
 */

import { http } from "./client";
import type { ApiCourseStatus } from "./courses";
import type { LmsEnrollmentSync } from "./lms";

export type ApiEnrollmentStatus = "pending" | "active" | "suspended" | "completed" | "cancelled";
export type ApiEnrollmentSource =
  "direct" | "admin" | "referral" | "affiliate" | "sales" | "import" | "order";

export interface ApiEnrollment {
  id: string;
  uuid: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  studentStatus: string;
  courseId: number;
  courseCode: string;
  courseTitle: string;
  courseShortTitle: string;
  courseStatus: ApiCourseStatus;
  categoryId: number | null;
  categoryName: string | null;
  instructorId: number | null;
  instructorName: string | null;
  instructorTitle: string | null;
  intake: string | null;
  intakeLabel: string | null;
  status: ApiEnrollmentStatus;
  source: ApiEnrollmentSource;
  sourceLabel: string;
  progress: number;
  enrolledAt: string;
  startedAt: string | null;
  /** Stored planned finish, or an estimate from the course duration (see the flag). */
  expectedCompletionAt: string | null;
  expectedCompletionEstimated: boolean;
  completedAt: string | null;
  suspendedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  notes: string;
  /** Certificates aren't issued here; this reports what's on record. */
  certificate: { status: "issued" | "eligible" | "none"; code: string | null };
  /** Existing order reference only (the Orders module manages orders). */
  order: {
    number: string;
    status: string;
    placedAt: string | null;
    total: number;
    paymentStatus: string | null;
    paidAt: string | null;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface EnrollmentStats {
  total: number;
  pending: number;
  active: number;
  suspended: number;
  completed: number;
  cancelled: number;
  averageProgress: number;
  nearCompletion: number;
  endingSoon: number;
  averageCompletionDays: number | null;
  withCertificate: number;
  cancellationRate: number;
}

export interface EnrollmentList {
  items: ApiEnrollment[];
  pagination: { page: number; perPage: number; total: number; totalPages: number };
  stats: EnrollmentStats;
}

export type EnrollmentSort =
  | "enrolled"
  | "student"
  | "course"
  | "progress"
  | "completed"
  | "started"
  | "expected"
  | "status"
  | "code";

export interface EnrollmentListParams {
  q?: string | undefined;
  student?: string | undefined;
  course?: string | undefined;
  status?: ApiEnrollmentStatus | "current" | undefined;
  intake?: string | undefined;
  source?: ApiEnrollmentSource | undefined;
  instructor?: string | undefined;
  category?: string | undefined;
  completion?: "completed" | "not_completed" | undefined;
  enrolled_from?: string | undefined;
  enrolled_to?: string | undefined;
  progress_min?: number | undefined;
  progress_max?: number | undefined;
  sort?: EnrollmentSort | undefined;
  dir?: "asc" | "desc" | undefined;
  page?: number | undefined;
  per_page?: number | undefined;
}

export interface EnrollmentDetail {
  enrollment: ApiEnrollment;
  /** The external LMS counterpart (null sync until the integration has handled it). */
  lms: { enabled: boolean; sync: LmsEnrollmentSync | null };
  student: { id: string; name: string; email: string; phone: string; city: string; status: string };
  course: {
    id: number;
    code: string;
    title: string;
    status: ApiCourseStatus;
    category: string | null;
    durationValue: number | null;
    durationUnit: "hours" | "days" | "weeks" | "months";
    durationHours: number | null;
    deliveryMode: string;
    certificate: boolean;
    modules: { title: string; durationHours: number }[];
  };
  timeline: {
    id: string;
    kind:
      | "enrolled"
      | "payment"
      | "started"
      | "suspended"
      | "reactivated"
      | "completed"
      | "certificate"
      | "cancelled";
    at: string;
    text: string;
  }[];
  activity: { id: string; action: string; text: string; at: string }[];
}

export interface EnrollmentOptions {
  courses: {
    id: number;
    code: string;
    title: string;
    shortTitle: string;
    status: ApiCourseStatus;
    price: number;
    effectivePrice: number;
    instructorId: number | null;
    intakes: string[];
  }[];
  instructors: { id: number; name: string; title: string; status: "active" | "inactive" }[];
  categories: { id: number; name: string }[];
  intakes: { id: string; label: string }[];
  sources: { id: ApiEnrollmentSource; label: string }[];
  statuses: ApiEnrollmentStatus[];
}

export interface EnrollmentStudentOption {
  id: string;
  name: string;
  email: string;
  status: string;
  /** Courses with a pending, active or suspended enrollment. */
  currentCourseIds: number[];
}

export interface CreateEnrollmentPayload {
  studentId: string;
  courseId?: number;
  /** Alternative to courseId (the Student pages use course codes). */
  courseCode?: string;
  intake: string;
  status?: "pending" | "active" | "completed";
  source?: ApiEnrollmentSource;
  /** YYYY-MM-DD */
  enrolledAt?: string;
  startDate?: string | null;
  expectedCompletionDate?: string | null;
  completedAt?: string;
  notes?: string;
  instructorId?: number | null;
  orderNumber?: string;
}

/** PUT is partial. Student, course, UUID, number and order reference can't be changed. */
export interface UpdateEnrollmentPayload {
  startDate?: string | null;
  expectedCompletionDate?: string | null;
  intake?: string | null;
  instructorId?: number | null;
  notes?: string;
  progress?: number;
  status?: ApiEnrollmentStatus;
  reason?: string;
}

const path = (id: string) => `/api/enrollments/${encodeURIComponent(id)}`;

export const enrollmentsApi = {
  list: (params: EnrollmentListParams = {}) => {
    const query: Record<string, string> = {};
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") query[key] = String(value);
    }
    return http.get<EnrollmentList>("/api/enrollments", query);
  },

  get: (id: string) => http.get<EnrollmentDetail>(path(id)),

  options: () => http.get<EnrollmentOptions>("/api/enrollments/options"),

  /** Up to 20 students matching the name, email or learner number. */
  studentOptions: (q: string) =>
    http.get<EnrollmentStudentOption[]>("/api/enrollments/student-options", q ? { q } : undefined),

  create: (body: CreateEnrollmentPayload) => http.post<EnrollmentDetail>("/api/enrollments", body),

  update: (id: string, body: UpdateEnrollmentPayload) => http.put<EnrollmentDetail>(path(id), body),

  /** Pending → active, suspended → active (resume), cancelled → active (reactivate). */
  activate: (id: string) => http.post<EnrollmentDetail>(`${path(id)}/activate`),

  suspend: (id: string, reason?: string) =>
    http.post<EnrollmentDetail>(`${path(id)}/suspend`, reason ? { reason } : {}),

  /** Sets progress to 100 and keeps the completion date. No certificate is generated. */
  complete: (id: string, completedAt?: string) =>
    http.post<EnrollmentDetail>(`${path(id)}/complete`, completedAt ? { completedAt } : {}),

  cancel: (id: string, reason: string) =>
    http.post<EnrollmentDetail>(`${path(id)}/cancel`, { reason }),
};
