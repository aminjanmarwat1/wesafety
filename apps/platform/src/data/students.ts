/**
 * The student shape the Super Admin student components render. Records come from the
 * Core PHP API (src/api/students.ts → src/hooks/useStudents.ts); nothing is stored here.
 */

export type StudentStatus = "active" | "inactive" | "suspended" | "pending";

export type Student = {
  /** Learner number, e.g. STU-10482 (also used in URLs). */
  id: string;
  name: string;
  email: string;
  phone: string;
  avatar?: string | undefined;
  dateOfBirth: string;
  gender: "Male" | "Female" | "Other";
  address: string;
  city: string;
  country: string;
  /** Primary group name, or "Unassigned". */
  studentGroup: string;
  groupId: string | null;
  coursesCount: number;
  activeEnrollments: number;
  completedCourses: number;
  enrollmentStatus: "none" | "pending" | "active" | "completed";
  status: StudentStatus;
  totalSpend: number;
  loyaltyPoints: number;
  /** Display date, e.g. "06 Sep 2026". */
  joinedAt: string;
  joinedAtIso: string;
  bio?: string | undefined;
};
