/**
 * Maps the real Student API (src/api/students.ts) onto the types the Admin student pages
 * already render, and form input back onto API payloads. No data lives here.
 */

import { ApiError } from "@/api/client";
import type { ApiStudentGroup } from "@/api/student-groups";
import type { ApiStudent, ApiStudentDetail, StudentListPage, StudentPayload } from "@/api/students";
import {
  FieldError,
  type AdminStudent,
  type StudentGroup,
  type StudentInput,
  type StudentListResult,
  type StudentProfile,
  type StudentRow,
  type StudentSource,
} from "@/services/adminStudentsApi";

/** A FieldError carrying every field the API rejected (forms show them all). */
export class StudentFieldErrors extends FieldError {
  constructor(
    field: string,
    message: string,
    public errors: Record<string, string>,
  ) {
    super(field, message);
  }
}

/** API 422 → StudentFieldErrors; anything else is rethrown with the API's safe message. */
export async function withStudentFieldErrors<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (e) {
    if (e instanceof ApiError && e.status === 422 && e.firstField) {
      const [field, message] = e.firstField;
      throw new StudentFieldErrors(field, message, e.errors);
    }
    throw e;
  }
}

export function toRow(s: ApiStudent): StudentRow {
  return {
    id: s.id,
    name: s.name,
    firstName: s.firstName,
    lastName: s.lastName,
    email: s.email,
    phone: s.phone,
    city: s.address.city,
    status: s.status,
    groupId: s.groupId,
    groupName: s.groupName,
    courseTitles: s.courses.map((c) => c.title),
    enrollmentStatus: s.enrollmentStatus,
    photo: s.photo,
    joinedAt: s.joinedAt,
  };
}

export function toListResult(page: StudentListPage): StudentListResult {
  return {
    items: page.items.map(toRow),
    total: page.pagination.total,
    page: page.pagination.page,
    pageCount: page.pagination.totalPages,
    stats: page.stats,
  };
}

export function toAdminStudent(s: ApiStudent, detail?: ApiStudentDetail): AdminStudent {
  return {
    id: s.id,
    firstName: s.firstName,
    lastName: s.lastName,
    email: s.email,
    phone: s.phone,
    altPhone: s.altPhone,
    dateOfBirth: s.dateOfBirth ?? "",
    gender: s.gender ?? "undisclosed",
    nationalId: s.nationalId,
    nationality: s.nationality,
    preferredContact: s.preferredContact,
    address: { ...s.address },
    username: s.username,
    status: s.status,
    emailVerified: false,
    groupId: s.groupId,
    enrollments: (detail?.enrollments ?? []).map((e) => ({
      id: e.id,
      courseId: e.courseId,
      intake: e.intake ?? "",
      completedAt: e.completedAt,
      cancelledAt: null,
      status: e.status,
      progress: e.progress,
      enrolledAt: e.enrolledAt,
    })),
    source: s.source as StudentSource,
    referredBy: detail?.referral?.affiliate ?? null,
    referredByStudentId: null,
    salesAgentId: null,
    joinedAt: s.joinedAt,
    lastActiveAt: s.lastActiveAt,
    notes: s.notes,
  };
}

export function toGroup(g: ApiStudentGroup): StudentGroup {
  return {
    id: g.id,
    name: g.name,
    description: g.description,
    color: g.color,
    intake: g.intake,
    createdAt: g.createdAt,
    memberCount: g.memberCount,
  };
}

export function toProfile(d: ApiStudentDetail, groups: StudentGroup[] | undefined): StudentProfile {
  const student = toAdminStudent(d.student, d);
  return {
    student,
    group:
      groups?.find((g) => g.id === d.student.groupId) ??
      (d.student.groupId
        ? {
            id: d.student.groupId,
            name: d.student.groupName ?? "",
            description: "",
            color: "blue",
            intake: null,
            createdAt: d.student.joinedAt,
            memberCount: 0,
          }
        : null),
    orders: d.orders.map((o) => ({
      id: o.id,
      courseId: o.courseId ?? "",
      amount: o.amount,
      refundAmount: 0,
      status: (o.status === "completed"
        ? "paid"
        : o.status) as StudentProfile["orders"][number]["status"],
      method: o.method ?? "—",
      date: o.date,
    })),
    activity: d.activity.map((a) => ({ id: a.id, kind: a.kind, text: a.text, at: a.at })),
    referral: d.referral,
    loyalty: {
      tier: (d.loyalty.tier ?? "Bronze") as StudentProfile["loyalty"]["tier"],
      points: d.loyalty.points,
      lifetimePoints: d.loyalty.lifetimePoints,
      nextTier: (d.loyalty.nextTier ?? null) as StudentProfile["loyalty"]["nextTier"],
      history: d.loyalty.history,
    },
    totals: {
      spend: d.summary.totalSpend,
      activeCourses: d.summary.active,
      completedCourses: d.summary.completed,
      enrolledCourses: d.summary.enrolled,
      overallProgress: d.summary.overallProgress,
      certificates: d.summary.certificates,
    },
    studentType: d.student.studentType,
  };
}

export function toPayload(input: StudentInput, mode: "create" | "edit"): StudentPayload {
  return {
    firstName: input.firstName.trim(),
    lastName: input.lastName.trim(),
    email: input.email.trim().toLowerCase(),
    phone: input.phone.trim(),
    altPhone: input.altPhone.trim(),
    dateOfBirth: input.dateOfBirth,
    gender: input.gender,
    nationalId: input.nationalId.trim(),
    nationality: input.nationality.trim(),
    preferredContact: input.preferredContact,
    address: { ...input.address },
    username: input.username.trim(),
    status: input.status,
    groupId: input.groupId,
    notes: input.notes.trim(),
    ...(mode === "create"
      ? {
          enrollments: input.enrollments.filter((e) => e.courseId),
          temporaryPassword: input.temporaryPassword ?? "",
        }
      : {}),
  };
}
