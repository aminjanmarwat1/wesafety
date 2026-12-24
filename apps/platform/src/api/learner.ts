/**
 * Learner portal — the signed-in learner's own courses, enrollments, orders, certificates,
 * activity and profile through /api/learner/*. Who the learner is comes from the session on the
 * server; nothing here sends a student, enrollment or user id.
 *
 * Learning happens in the external LMS: a course's content, progress and completion live there.
 * TST shows the course, its enrollment and whether the LMS is ready, and Start Course asks the
 * server for the LMS link (`launch`) — the browser never talks to the LMS API.
 */
import { http } from "./client";

/** The enrollment's own status (the enrollment lifecycle — never derived in the browser). */
export type CourseStatus = "pending" | "active" | "suspended" | "completed";
export type EnrollmentStatus = CourseStatus | "cancelled";
export type CourseAccess = "open" | "read_only" | "locked";
/**
 * Where the learner stands in the external LMS: ready (Start Course), no_url (access ready but the
 * LMS gives no direct link), setting_up (LMS enrollment pending or failed — staff are notified),
 * unavailable (no LMS set up for this course), locked (the TST enrollment isn't open).
 */
export type LmsState = "ready" | "no_url" | "setting_up" | "unavailable" | "locked";
export interface LmsAccess {
  state: LmsState;
  /** Learner-facing explanation when it isn't ready. */
  note: string | null;
}
export type CourseCoverTone =
  | "blue"
  | "navy"
  | "sky"
  | "indigo"
  | "teal"
  | "slate"
  | "emerald"
  | "amber"
  | "violet"
  | "rose"
  | "cyan";

export interface StudentCourse {
  /** The course code — the course page's URL id. */
  id: string;
  enrollmentId: string;
  title: string;
  /** Short label for the cover art. */
  code: string;
  awardingBody: string;
  category: string;
  instructor: string | null;
  cover: CourseCoverTone | string;
  imageUrl: string | null;
  status: CourseStatus;
  /** Outline modules in the course catalogue (0 when there is no outline). */
  modules: number;
  hours: number | null;
  enrolledAt: string;
  startsAt: string | null;
  expectedEndAt: string | null;
  completedAt: string | null;
  /** Issuance is LMS data (no provider contract yet); only whether the course offers one. */
  certificate: { offered: boolean };
  access: CourseAccess;
  accessNote: string | null;
  lms: LmsAccess;
}

export type StudentActivityKind =
  | "account"
  | "profile"
  | "loyalty"
  | "enrolled"
  | "activated"
  | "suspended"
  | "certificate"
  | "cancelled"
  | "progress"
  | "order"
  | "payment"
  | "refund";

export interface StudentActivity {
  id: string;
  kind: StudentActivityKind;
  title: string;
  detail: string;
  at: string;
}

export interface StudentDashboard {
  student: { name: string; studentId: string };
  /** The course to continue (null when there's nothing active yet). */
  featured: StudentCourse | null;
  kpis: { enrolled: number; active: number; completed: number };
  courses: StudentCourse[];
  /** Where the learner's active courses stand in the external LMS. */
  access: { active: number; ready: number; settingUp: number; unavailable: number };
  activity: StudentActivity[];
}

/** One entry of the course outline in TST's catalogue (no progress — that's in the LMS). */
export interface OutlineModule {
  no: number;
  title: string;
  hours: number;
  topics: number;
}

export interface CoursePlayer {
  course: StudentCourse;
  outline: OutlineModule[];
  about: {
    description: string;
    level: string;
    deliveryMode: string;
    language: string;
    intake: string | null;
  };
}

export interface EnrollmentEvent {
  id: string;
  at: string;
  title: string;
  detail: string | null;
  tone: "default" | "success" | "warning" | "danger";
}

export interface StudentEnrollment {
  /** The enrollment number (ENR-…). */
  id: string;
  /** The course code (the course page's URL id). */
  courseId: string;
  course: string;
  code: string;
  cover: string;
  imageUrl: string | null;
  awardingBody: string;
  status: EnrollmentStatus;
  modules: number;
  enrolledAt: string;
  startsAt: string | null;
  completedAt: string | null;
  certificate: StudentCourse["certificate"];
  access: CourseAccess;
  accessNote: string | null;
  lms: LmsAccess;
  order: {
    id: string;
    placedAt: string;
    fee: number;
    discount: number;
    discountLabel: string | null;
    total: number;
  } | null;
  payment: {
    status: "paid" | "awaiting" | "refunded" | "cancelled";
    method: string;
    reference: string | null;
    paidAt: string | null;
    refundedAt: string | null;
  } | null;
  /** Oldest first. */
  activity: EnrollmentEvent[];
}

export type OrderStatus = "paid" | "pending" | "refunded" | "cancelled";

export interface StudentOrder {
  id: string;
  placedAt: string;
  course: string;
  courseId: string | null;
  code: string;
  cover: string;
  imageUrl: string | null;
  awardingBody: string;
  enrollmentId: string | null;
  enrollmentStatus: EnrollmentStatus | null;
  items: number;
  fee: number;
  discount: number;
  discountLabel: string | null;
  total: number;
  paid: number;
  refunded: number;
  status: OrderStatus;
  paymentStatus: string;
  method: string;
  transaction: {
    /** The latest payment's reference. */
    id: string | null;
    gateway: string;
    reference: string | null;
    paidAt: string | null;
    refundedAt: string | null;
    refundId: string | null;
  };
  cancelledAt: string | null;
  note: string | null;
}

export interface StudentCertificate {
  /** The certificate code (or the enrollment number while it awaits issue). */
  id: string;
  code: string | null;
  status: "issued" | "awaiting";
  enrollmentId: string;
  courseId: string;
  course: string;
  coverLabel: string;
  cover: string;
  imageUrl: string | null;
  awardingBody: string;
  issuer: string;
  studentName: string;
  studentId: string;
  issuedAt: string;
  hours: number | null;
  modules: number;
}

export interface ActivityPage {
  items: StudentActivity[];
  total: number;
  totalPages: number;
  page: number;
  pageSize: number;
}

export type Gender = "Male" | "Female" | "Other" | "Prefer not to say";
export const GENDERS: readonly Gender[] = ["Male", "Female", "Other", "Prefer not to say"];

export interface ProfileEditable {
  phone: string;
  dateOfBirth: string;
  gender: Gender;
  country: string;
  city: string;
  address: string;
}

export interface ProfileEvent {
  id: string;
  title: string;
  detail: string;
  at: string;
}

export interface StudentProfile extends ProfileEditable {
  name: string;
  studentId: string;
  email: string;
  photo: string | null;
  memberSince: string;
  status: string;
  /** Certificates and learning hours are LMS data: not served until a provider contract exists. */
  summary: { enrolled: number; completed: number };
  /** Recent sign-ins and password changes (device only — never the IP). */
  logins: (ProfileEvent & { device: string; location: string })[];
  courseActivity: ProfileEvent[];
}

const enc = encodeURIComponent;

export const learnerApi = {
  dashboard: () => http.get<StudentDashboard>("/api/learner/dashboard"),
  courses: () => http.get<StudentCourse[]>("/api/learner/courses"),
  player: (courseId: string) => http.get<CoursePlayer>(`/api/learner/courses/${enc(courseId)}`),
  /** The external LMS link for this course — only when the learner's LMS access is ready (409 otherwise). */
  launch: (courseId: string) =>
    http.get<{ url: string }>(`/api/learner/courses/${enc(courseId)}/launch`),
  enrollments: () => http.get<StudentEnrollment[]>("/api/learner/enrollments"),
  orders: () => http.get<StudentOrder[]>("/api/learner/orders"),
  certificates: () => http.get<StudentCertificate[]>("/api/learner/certificates"),
  activity: (page = 1, pageSize = 20) =>
    http.get<ActivityPage>("/api/learner/activity", { page, pageSize }),
  profile: () => http.get<StudentProfile>("/api/learner/profile"),
  updateProfile: (patch: ProfileEditable) =>
    http.put<StudentProfile>("/api/learner/profile", patch),
  setPhoto: (photo: string | null) =>
    http.put<{ photo: string | null }>("/api/learner/profile/photo", { photo }),
};
