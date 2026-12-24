import { useMemo } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { studentGroupsApi, type StudentGroupPayload } from "@/api/student-groups";
import {
  studentsApi,
  type ApiStudent,
  type BulkAction,
  type StudentListParams,
  type StudentPayload,
} from "@/api/students";
import type { Student, StudentStatus } from "@/data/students";

/**
 * Super Admin → Students. Every read and write goes to the Core PHP API; these hooks only
 * shape the data for the existing components and keep the caches in step.
 */

export const formatJoined = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

const GENDER: Record<string, Student["gender"]> = { male: "Male", female: "Female" };

export function toStudentCard(s: ApiStudent, extra?: { spend?: number; points?: number }): Student {
  return {
    id: s.id,
    name: s.name,
    email: s.email,
    phone: s.phone,
    avatar: s.photo ?? undefined,
    dateOfBirth: s.dateOfBirth ?? "",
    gender: GENDER[s.gender ?? ""] ?? "Other",
    address: s.address.line1,
    city: s.address.city,
    country: s.address.country,
    studentGroup: s.groupName ?? "Unassigned",
    groupId: s.groupId,
    coursesCount: s.coursesCount,
    activeEnrollments: s.activeEnrollments,
    completedCourses: s.completedCourses,
    enrollmentStatus: s.enrollmentStatus,
    status: s.status,
    totalSpend: extra?.spend ?? 0,
    loyaltyPoints: extra?.points ?? 0,
    joinedAt: formatJoined(s.joinedAt),
    joinedAtIso: s.joinedAt,
    bio: s.notes || undefined,
  };
}

export function useStudentsPage(params: StudentListParams) {
  const q = useQuery({
    queryKey: ["students", "list", params],
    queryFn: () => studentsApi.list(params),
    placeholderData: keepPreviousData,
    retry: false,
  });
  return {
    data: q.data,
    students: (q.data?.items ?? []).map((s) => toStudentCard(s)),
    loading: q.isPending,
    fetching: q.isFetching,
    error: q.isError,
    refetch: () => void q.refetch(),
  };
}

export function useStudentDetail(id: string | null) {
  const q = useQuery({
    queryKey: ["students", "detail", id],
    queryFn: () => studentsApi.get(id!),
    enabled: Boolean(id),
    retry: false,
  });
  const d = q.data;
  return {
    data: d,
    student: d
      ? toStudentCard(d.student, { spend: d.summary.totalSpend, points: d.loyalty.points })
      : undefined,
    loading: q.isPending && Boolean(id),
    error: q.isError,
    notFound: (q.error as { status?: number } | null)?.status === 404,
    refetch: () => void q.refetch(),
  };
}

export function useStudentFormOptions() {
  const q = useQuery({
    queryKey: ["students", "options"],
    queryFn: studentsApi.options,
    staleTime: 60_000,
  });
  return { data: q.data, loading: q.isPending };
}

export function useGroupsList(search = "") {
  const q = useQuery({
    queryKey: ["student-groups", "list", search],
    queryFn: () => studentGroupsApi.list(search),
    placeholderData: keepPreviousData,
    retry: false,
  });
  return { data: q.data, loading: q.isPending, error: q.isError, refetch: () => void q.refetch() };
}

export function useGroupDetail(id: string | null) {
  const q = useQuery({
    queryKey: ["student-groups", "detail", id],
    queryFn: () => studentGroupsApi.get(id!),
    enabled: Boolean(id),
    retry: false,
  });
  return {
    data: q.data,
    loading: q.isPending && Boolean(id),
    error: q.isError,
    refetch: () => void q.refetch(),
  };
}

/** Every change goes to the API, then all student/group views refresh. */
export function useStudentActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    async function run<R>(p: Promise<R>): Promise<R> {
      const r = await p;
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["students"] }),
        qc.invalidateQueries({ queryKey: ["student-groups"] }),
        qc.invalidateQueries({ queryKey: ["admin-students"] }),
        qc.invalidateQueries({ queryKey: ["admin-student-groups"] }),
      ]);
      return r;
    }
    const BULK: Record<StudentStatus, BulkAction> = {
      active: "activate",
      inactive: "deactivate",
      suspended: "suspend",
      pending: "pending",
    };
    return {
      create: (body: StudentPayload) => run(studentsApi.create(body)),
      update: (id: string, body: StudentPayload) => run(studentsApi.update(id, body)),
      setStatus: (id: string, status: StudentStatus) =>
        run<unknown>(
          status === "pending"
            ? studentsApi.bulk("pending", [id])
            : studentsApi.setStatus(id, status),
        ),
      bulkStatus: (ids: string[], status: StudentStatus) =>
        run(studentsApi.bulk(BULK[status], ids)),
      archive: (id: string) => run(studentsApi.archive(id)),
      bulkArchive: (ids: string[]) => run(studentsApi.bulk("archive", ids)),
      assignGroup: (ids: string[], groupId: string | null) =>
        run(studentsApi.bulk("assign_group", ids, groupId)),
      createGroup: (body: StudentGroupPayload) => run(studentGroupsApi.create(body)),
      updateGroup: (id: string, body: StudentGroupPayload) =>
        run(studentGroupsApi.update(id, body)),
      archiveGroup: (id: string) => run(studentGroupsApi.archive(id)),
      addMembers: (id: string, studentIds: string[]) =>
        run(studentGroupsApi.addMembers(id, studentIds)),
      removeMember: (id: string, studentId: string) =>
        run(studentGroupsApi.removeMember(id, studentId)),
    };
  }, [qc]);
}

/** All rows matching the current filters, page by page — for CSV export. */
export async function fetchAllStudents(params: StudentListParams): Promise<Student[]> {
  const out: Student[] = [];
  for (let page = 1; page <= 50; page++) {
    const r = await studentsApi.list({ ...params, page, per_page: 100 });
    out.push(...r.items.map((s) => toStudentCard(s)));
    if (page >= r.pagination.totalPages) break;
  }
  return out;
}
