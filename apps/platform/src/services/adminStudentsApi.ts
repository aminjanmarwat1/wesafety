/**
 * Shared student types and form helpers for the Admin Student pages. The pages read and write
 * the Core PHP API through `src/api/students.ts` (see `useAdminStudents.ts`).
 */
import type { ApiStudentDetail } from "@/api/students";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Account status (the real Student API adds suspended and pending). */
export type StudentStatus = "active" | "inactive" | "suspended" | "pending";
export type Gender = "female" | "male" | "other" | "undisclosed";
export type ContactMethod = "email" | "phone" | "whatsapp";
export type StudentSource = "Direct" | "Referral" | "Affiliate" | "Sales" | "Admin" | "Import";
export type EnrollmentStatus = "active" | "pending" | "suspended" | "completed" | "cancelled";

export interface StudentAddress {
  line1: string;
  line2: string;
  city: string;
  province: string;
  postalCode: string;
  country: string;
}

export interface StudentEnrollment {
  id: string;
  courseId: string;
  intake: string;
  completedAt: string | null;
  cancelledAt: string | null;
  status: EnrollmentStatus;
  progress: number;
  enrolledAt: string;
}

export interface AdminStudent {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  altPhone: string;
  dateOfBirth: string;
  gender: Gender;
  nationalId: string;
  nationality: string;
  preferredContact: ContactMethod;
  address: StudentAddress;
  username: string;
  status: StudentStatus;
  emailVerified: boolean;
  groupId: string | null;
  enrollments: StudentEnrollment[];
  source: StudentSource;
  /** Affiliate name when source is "Affiliate". */
  referredBy: string | null;
  /** Referring student when source is "Referral" (student-to-student programme). */
  referredByStudentId: string | null;
  /** Sales agent who looks after this customer (source "Sales"). */
  salesAgentId: string | null;
  joinedAt: string;
  lastActiveAt: string | null;
  notes: string;
}

/** What the add/edit form and the importer send. */
export interface StudentInput {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  altPhone: string;
  dateOfBirth: string;
  gender: Gender;
  nationalId: string;
  nationality: string;
  preferredContact: ContactMethod;
  address: StudentAddress;
  username: string;
  status: StudentStatus;
  sendWelcome: boolean;
  /** Create only: lets the learner sign in; they must change it at first sign-in. */
  temporaryPassword?: string;
  groupId: string | null;
  /** Only used on create — enrollments are managed from the profile afterwards. */
  enrollments: { courseId: string; intake: string }[];
  notes: string;
}

export type GroupColor = "blue" | "emerald" | "amber" | "violet" | "rose" | "cyan";

export interface StudentGroup {
  id: string;
  name: string;
  description: string;
  color: GroupColor;
  intake: string | null;
  createdAt: string;
  memberCount: number;
}

export type GroupInput = Pick<StudentGroup, "name" | "description" | "color" | "intake">;

export type SortKey = "name" | "id" | "courses" | "status" | "joined";

export interface StudentListQuery {
  search: string;
  status: StudentStatus | "all";
  groupId: string | "all" | "none";
  courseId: string | "all";
  sort: SortKey;
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
}

export interface StudentRow {
  id: string;
  name: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  city: string;
  status: StudentStatus;
  groupId: string | null;
  groupName: string | null;
  courseTitles: string[];
  /** Overall enrollment state (real API only). */
  enrollmentStatus?: "none" | "pending" | "active" | "completed";
  photo?: string | null;
  joinedAt: string;
}

export interface StudentListResult {
  items: StudentRow[];
  total: number;
  page: number;
  pageCount: number;
  stats: {
    total: number;
    active: number;
    inactive: number;
    newThisMonth: number;
    suspended?: number;
    pending?: number;
  };
}

export interface StudentOrder {
  id: string;
  courseId: string;
  amount: number;
  refundAmount: number;
  status: "paid" | "pending" | "refunded" | "failed" | "cancelled" | "refund_requested";
  method: string;
  date: string;
}

export interface StudentActivityItem {
  id: string;
  kind: "registration" | "enrollment" | "payment" | "completion" | "login" | "support" | "profile";
  text: string;
  at: string;
}

/** The learner's affiliate attribution (real API). Learners have no referral codes of their own. */
export type StudentReferral = ApiStudentDetail["referral"];

export interface StudentLoyalty {
  tier: "Bronze" | "Silver" | "Gold" | "Platinum";
  points: number;
  lifetimePoints: number;
  nextTier: { name: string; at: number } | null;
  history: { id: string; description: string; points: number; date: string }[];
}

export interface StudentProfile {
  student: AdminStudent;
  group: StudentGroup | null;
  orders: StudentOrder[];
  activity: StudentActivityItem[];
  referral: StudentReferral;
  loyalty: StudentLoyalty;
  totals: {
    spend: number;
    activeCourses: number;
    completedCourses: number;
    /** Real API only. */
    enrolledCourses?: number;
    overallProgress?: number;
    certificates?: number;
  };
  /** Real API only. */
  studentType?: "individual" | "corporate";
}

/** A validation error the form can pin to one field (e.g. a duplicate email). */
export class FieldError extends Error {
  readonly field: string;
  constructor(field: string, message: string) {
    super(message);
    this.field = field;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export const fullName = (s: Pick<AdminStudent, "firstName" | "lastName">) =>
  `${s.firstName} ${s.lastName}`.trim();

export function emptyStudentInput(): StudentInput {
  return {
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    altPhone: "",
    dateOfBirth: "",
    gender: "undisclosed",
    nationalId: "",
    nationality: "Pakistani",
    preferredContact: "email",
    address: { line1: "", line2: "", city: "", province: "", postalCode: "", country: "Pakistan" },
    username: "",
    status: "active",
    sendWelcome: true,
    groupId: null,
    enrollments: [],
    notes: "",
  };
}

export function studentToInput(student: AdminStudent): StudentInput {
  return {
    firstName: student.firstName,
    lastName: student.lastName,
    email: student.email,
    phone: student.phone,
    altPhone: student.altPhone,
    dateOfBirth: student.dateOfBirth,
    gender: student.gender,
    nationalId: student.nationalId,
    nationality: student.nationality,
    preferredContact: student.preferredContact,
    address: { ...student.address },
    username: student.username,
    status: student.status,
    sendWelcome: false,
    groupId: student.groupId,
    enrollments: [],
    notes: student.notes,
  };
}
