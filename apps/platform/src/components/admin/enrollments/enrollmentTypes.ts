/**
 * View types for the Admin Enrollments pages. Rows come straight from the Core PHP API
 * (`src/api/enrollments.ts`); this file only adds the list-page query shape.
 */
import type { ApiEnrollment, ApiEnrollmentStatus, EnrollmentStats } from "@/api/enrollments";

export type EnrollmentStatus = ApiEnrollmentStatus;
export type EnrollmentRow = ApiEnrollment;

export type EnrollmentSortKey = "enrolled" | "progress" | "completed" | "student";

export interface EnrollmentListQuery {
  search: string;
  status: EnrollmentStatus | "all";
  /** Course database id, as a string. */
  courseId: string | "all";
  intake: string | "all";
  sort: EnrollmentSortKey;
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
}

export interface EnrollmentListResult {
  items: EnrollmentRow[];
  total: number;
  page: number;
  pageCount: number;
  stats: EnrollmentStats;
}
