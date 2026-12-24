/**
 * Student Management, backed by the Core PHP API (/api/students). The public student id
 * is the learner number (e.g. "STU-10482"). Pages use these calls through hooks only.
 */

import { http } from "./client";
import type { ApiReferralSource, ApiReferralStatus } from "./referrals";

export type StudentAccountStatus = "active" | "inactive" | "suspended" | "pending";
export type StudentEnrollmentStatus = "none" | "pending" | "active" | "completed";
export type StudentGender = "male" | "female" | "other" | "undisclosed";
export type StudentSourceLabel = "Direct" | "Referral" | "Affiliate" | "Sales" | "Admin" | "Import";

export interface ApiStudentAddress {
  line1: string;
  line2: string;
  city: string;
  province: string;
  postalCode: string;
  country: string;
}

export interface ApiStudentCourse {
  id: string;
  title: string;
  shortTitle: string;
  status: "active" | "pending" | "suspended" | "completed" | "cancelled";
  progress: number;
}

export interface ApiStudent {
  id: string;
  firstName: string;
  lastName: string;
  name: string;
  email: string;
  phone: string;
  altPhone: string;
  photo: string | null;
  dateOfBirth: string | null;
  gender: StudentGender | null;
  nationalId: string;
  nationality: string;
  preferredContact: "email" | "phone" | "whatsapp";
  address: ApiStudentAddress;
  username: string;
  status: StudentAccountStatus;
  studentType: "individual" | "corporate";
  source: StudentSourceLabel;
  groups: { id: string; name: string }[];
  groupId: string | null;
  groupName: string | null;
  courses: ApiStudentCourse[];
  coursesCount: number;
  activeEnrollments: number;
  completedCourses: number;
  enrollmentStatus: StudentEnrollmentStatus;
  notes: string;
  hasAccount: boolean;
  joinedAt: string;
  lastActiveAt: string | null;
}

export interface StudentStats {
  total: number;
  active: number;
  inactive: number;
  suspended: number;
  pending: number;
  newThisMonth: number;
  completed: number;
}

export interface StudentListPage {
  items: ApiStudent[];
  pagination: { page: number; perPage: number; total: number; totalPages: number };
  stats: StudentStats;
}

/** Query string for GET /api/students (empty values are left out). */
export interface StudentListParams {
  q?: string;
  status?: StudentAccountStatus | "";
  course?: string;
  group?: string;
  enrollments?: "" | "0" | "1" | "2" | "3+";
  enrollment_status?: "" | "active" | "pending" | "completed";
  registered?: "" | "this_month" | "last_30_days" | "this_year";
  registered_from?: string;
  registered_to?: string;
  sort?: "name" | "id" | "courses" | "status" | "joined";
  dir?: "asc" | "desc";
  page?: number;
  per_page?: number;
}

export interface ApiEnrollment {
  id: string;
  courseId: string;
  courseTitle: string;
  courseShortTitle: string;
  intake: string | null;
  intakeLabel: string | null;
  status: "active" | "pending" | "suspended" | "completed" | "cancelled";
  progress: number;
  enrolledAt: string;
  completedAt: string | null;
  certificateCode: string | null;
}

export interface ApiStudentActivity {
  id: string;
  action: string;
  kind: "registration" | "enrollment" | "login" | "profile";
  text: string;
  at: string;
}

export interface ApiStudentDetail {
  student: ApiStudent;
  /** The learner's affiliate attribution (live first, else the latest). Learners never refer. */
  referral: {
    /** Partner code and affiliate name. */
    code: string;
    affiliate: string;
    /** REF-000123 */
    id: string;
    status: ApiReferralStatus;
    statusLabel: string;
    /** AFF-0001 */
    affiliateId: string;
    source: ApiReferralSource;
    sourceLabel: string;
    registeredAt: string | null;
  } | null;
  enrollments: ApiEnrollment[];
  summary: {
    enrolled: number;
    active: number;
    completed: number;
    overallProgress: number;
    certificates: number;
    totalSpend: number;
  };
  orders: {
    id: string;
    courseId: string | null;
    amount: number;
    status: string;
    method: string | null;
    date: string;
  }[];
  loyalty: {
    points: number;
    lifetimePoints: number;
    tier: string | null;
    nextTier?: { name: string; at: number } | null;
    history: { id: string; description: string; points: number; date: string }[];
  };
  activity: ApiStudentActivity[];
}

export interface StudentOptions {
  courses: { id: string; title: string; shortTitle: string; status: string; price: number }[];
  groups: { id: string; name: string }[];
  intakes: { id: string; label: string }[];
  statuses: StudentAccountStatus[];
}

/** Body for create/update. Address fields report errors as "address.city" etc. */
export interface StudentPayload {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  altPhone?: string;
  dateOfBirth?: string;
  gender?: StudentGender | "";
  nationalId?: string;
  nationality?: string;
  preferredContact?: "email" | "phone" | "whatsapp";
  address: Partial<ApiStudentAddress>;
  username?: string;
  status: StudentAccountStatus;
  studentType?: "individual" | "corporate";
  /** Create only: leave empty for an automatic learner number. */
  learnerNumber?: string;
  /** Create only: lets the learner sign in (they must change it first). */
  temporaryPassword?: string;
  /** The student's group; null removes them from every group. Omit to leave unchanged. */
  groupId?: string | null;
  enrollments?: { courseId: string; intake: string }[];
  notes?: string;
  /** Data URL to replace, the existing URL to keep, null to remove. */
  photo?: string | null;
}

export type BulkAction =
  "activate" | "deactivate" | "suspend" | "pending" | "archive" | "assign_group";

export type ImportField =
  | "firstName"
  | "lastName"
  | "fullName"
  | "email"
  | "phone"
  | "city"
  | "country"
  | "group"
  | "course";

export interface ImportRowResult {
  line: number;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  city: string;
  country: string;
  group: string | null;
  course: string | null;
  status: "valid" | "invalid" | "duplicate" | "imported";
  errors: string[];
  warnings: string[];
  studentId?: string;
}

export interface ImportResult {
  dryRun: boolean;
  summary: { total: number; valid: number; invalid: number; duplicates: number; imported: number };
  ignoredColumns: string[];
  rows: ImportRowResult[];
}

const path = (id: string) => `/api/students/${encodeURIComponent(id)}`;

export const studentsApi = {
  list: (params: StudentListParams) =>
    http.get<StudentListPage>(
      "/api/students",
      params as Record<string, string | number | undefined>,
    ),

  options: () => http.get<StudentOptions>("/api/students/options"),

  get: (id: string) => http.get<ApiStudentDetail>(path(id)),

  create: (body: StudentPayload) => http.post<ApiStudent>("/api/students", body),

  update: (id: string, body: StudentPayload) => http.put<ApiStudent>(path(id), body),

  /** One endpoint per status change; the API keeps the login account in step. */
  setStatus: (id: string, status: "active" | "inactive" | "suspended") =>
    http.post<ApiStudent>(
      `${path(id)}/${{ active: "activate", inactive: "deactivate", suspended: "suspend" }[status]}`,
    ),

  /** Enrol from the student profile. Field errors on `courseId` / `intake`. */
  enroll: (id: string, courseId: string, intake: string) =>
    http.post<ApiStudentDetail>(`${path(id)}/enroll`, { courseId, intake }),

  /** Archive (soft delete). Orders, payments, enrollments and referrals are kept. */
  archive: (id: string) =>
    http.delete<{ id: string; archived: true; keptRecords: Record<string, number> }>(path(id)),

  bulk: (action: BulkAction, ids: string[], groupId?: string | null) =>
    http.post<{ action: BulkAction; affected: number }>("/api/students/bulk", {
      action,
      ids,
      ...(action === "assign_group" ? { groupId: groupId ?? "" } : {}),
    }),

  /** Server-side CSV parse + validation. `dryRun: true` previews; false inserts the valid rows. */
  importCsv: (input: {
    csv: string;
    mapping: Partial<Record<ImportField, number>>;
    dryRun: boolean;
    defaultGroupId?: string | null;
  }) => http.post<ImportResult>("/api/students/import", input),
};
