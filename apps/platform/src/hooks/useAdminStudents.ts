import { useMemo } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/api/client";
import { enrollmentsApi } from "@/api/enrollments";
import { studentGroupsApi } from "@/api/student-groups";
import { studentsApi } from "@/api/students";
import {
  toAdminStudent,
  toGroup,
  toListResult,
  toPayload,
  toProfile,
  withStudentFieldErrors,
} from "@/components/admin/students/studentAdapters";
import type { MockScenario } from "@/services/adminDashboardApi";
import type {
  GroupInput,
  StudentInput,
  StudentListQuery,
  StudentStatus,
} from "@/services/adminStudentsApi";

/**
 * Admin Students pages read and change students only through these hooks. Everything
 * comes from the Core PHP API (/api/students, /api/student-groups).
 */

const KEYS = {
  all: ["admin-students"] as const,
  list: (query: StudentListQuery) => ["admin-students", "list", query] as const,
  profile: (id: string) => ["admin-students", "profile", id] as const,
  groups: ["admin-student-groups"] as const,
  options: ["admin-students", "options"] as const,
};

/** Server-side search, filters, sort and paging. (`_scenario` is ignored — no mock states.) */
export function useStudentsList(query: StudentListQuery, _scenario: MockScenario = "default") {
  const result = useQuery({
    queryKey: KEYS.list(query),
    queryFn: async () =>
      toListResult(
        await studentsApi.list({
          q: query.search.trim(),
          status: query.status === "all" ? "" : query.status,
          group: query.groupId === "all" ? "" : query.groupId,
          course: query.courseId === "all" ? "" : query.courseId,
          sort: query.sort,
          dir: query.dir,
          page: query.page,
          per_page: query.pageSize,
        }),
      ),
    placeholderData: keepPreviousData,
    retry: false,
  });
  return {
    data: result.data,
    loading: result.isPending,
    error: result.isError,
    refreshing: result.isFetching && !result.isPending,
    refetch: () => void result.refetch(),
  };
}

export function useStudentGroups() {
  const result = useQuery({
    queryKey: KEYS.groups,
    queryFn: async () => (await studentGroupsApi.list()).items.map(toGroup),
    retry: false,
  });
  return {
    data: result.data,
    loading: result.isPending,
    error: result.isError,
    refetch: () => void result.refetch(),
  };
}

export function useStudentProfile(id: string) {
  const groups = useStudentGroups();
  const result = useQuery({
    queryKey: KEYS.profile(id),
    queryFn: async () => {
      try {
        return await studentsApi.get(id);
      } catch (e) {
        if ((e as { status?: number }).status === 404) return null;
        throw e;
      }
    },
    retry: false,
  });
  return {
    data:
      result.data === undefined ? undefined : result.data && toProfile(result.data, groups.data),
    loading: result.isPending,
    error: result.isError,
    refetch: () => void result.refetch(),
  };
}

/** One group with its members, the courses they take and the group's activity. */
export function useStudentGroup(id: string | null) {
  const result = useQuery({
    queryKey: ["student-groups", "detail", id],
    queryFn: () => studentGroupsApi.get(id!),
    enabled: Boolean(id),
    retry: false,
  });
  return {
    data: result.data,
    loading: result.isPending && Boolean(id),
    error: result.isError,
    refetch: () => void result.refetch(),
  };
}

/** Courses, intakes and groups for Student forms and filters (from the database). */
export function useStudentOptions() {
  const result = useQuery({
    queryKey: KEYS.options,
    queryFn: studentsApi.options,
    staleTime: 60_000,
  });
  const data = result.data;
  return useMemo(
    () => ({
      loading: result.isPending,
      courses: data?.courses ?? [],
      /** Courses open for new enrollments (Courses module status "active"). */
      publishedCourses: (data?.courses ?? []).filter((c) => c.status === "active"),
      intakes: data?.intakes ?? [],
      /** Intakes still open for new enrollments. */
      openIntakes: (data?.intakes ?? []).filter((i) => i.id >= "2026-10"),
      courseTitle: (id: string) => data?.courses.find((c) => c.id === id)?.title ?? id,
      coursePrice: (id: string) => data?.courses.find((c) => c.id === id)?.price ?? 0,
      intakeLabel: (id: string) => data?.intakes.find((i) => i.id === id)?.label ?? id,
    }),
    [data, result.isPending],
  );
}

/** Every row matching the filters (optionally only `ids`) — fetched page by page for CSV export. */
export async function fetchStudentRowsForExport(
  query: Omit<StudentListQuery, "page" | "pageSize">,
  ids?: string[],
) {
  const rows = [];
  for (let page = 1; page <= 50; page++) {
    const result = await studentsApi.list({
      q: query.search.trim(),
      status: query.status === "all" ? "" : query.status,
      group: query.groupId === "all" ? "" : query.groupId,
      course: query.courseId === "all" ? "" : query.courseId,
      sort: query.sort,
      dir: query.dir,
      page,
      per_page: 100,
    });
    rows.push(...toListResult(result).items);
    if (page >= result.pagination.totalPages) break;
  }
  return ids ? rows.filter((row) => ids.includes(row.id)) : rows;
}

/**
 * All student/group changes. Each one waits for the API, then refreshes every cached
 * student list, profile and group count so all open views agree.
 */
export function useStudentMutations() {
  const queryClient = useQueryClient();

  return useMemo(() => {
    async function run<R>(request: Promise<R>): Promise<R> {
      const result = await withStudentFieldErrors(request);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: KEYS.all }),
        queryClient.invalidateQueries({ queryKey: KEYS.groups }),
        queryClient.invalidateQueries({ queryKey: ["student-groups"] }),
        queryClient.invalidateQueries({ queryKey: ["students"] }),
      ]);
      return result;
    }
    const bulkStatus = {
      active: "activate",
      inactive: "deactivate",
      suspended: "suspend",
      pending: "pending",
    } as const;

    return {
      create: async (input: StudentInput) =>
        toAdminStudent(await run(studentsApi.create(toPayload(input, "create")))),
      update: async (id: string, input: StudentInput) =>
        toAdminStudent(await run(studentsApi.update(id, toPayload(input, "edit")))),
      setStatus: async (ids: string[], status: StudentStatus) =>
        (await run(studentsApi.bulk(bulkStatus[status], ids))).affected,
      /** Archives (soft delete) — linked orders, payments and enrollments are kept. */
      remove: async (ids: string[]) => (await run(studentsApi.bulk("archive", ids))).affected,
      assignGroup: async (ids: string[], groupId: string | null) =>
        (await run(studentsApi.bulk("assign_group", ids, groupId))).affected,
      /** The profile's "Enroll" action goes through the Enrollment module (POST /api/enrollments). */
      enroll: async (id: string, courseId: string, intake: string) => {
        try {
          const detail = await run(
            enrollmentsApi.create({ studentId: id, courseCode: courseId, intake, source: "admin" }),
          );
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ["admin-enrollments"] }),
            queryClient.invalidateQueries({ queryKey: ["enrollments"] }),
          ]);
          return detail;
        } catch (e) {
          // Show the field message ("Already enrolled in …") rather than "Validation failed."
          const first = e instanceof ApiError && e.errors ? Object.values(e.errors)[0] : undefined;
          throw first ? new Error(first) : e;
        }
      },
      createGroup: async (input: GroupInput) => toGroup(await run(studentGroupsApi.create(input))),
      updateGroup: async (id: string, input: GroupInput) => {
        await run(studentGroupsApi.update(id, input));
      },
      deleteGroup: async (id: string) => {
        await run(studentGroupsApi.archive(id));
      },
      addGroupMembers: (groupId: string, studentIds: string[], exclusive = false) =>
        run(studentGroupsApi.addMembers(groupId, studentIds, exclusive)),
      removeGroupMember: (groupId: string, studentId: string) =>
        run(studentGroupsApi.removeMember(groupId, studentId)),
    };
  }, [queryClient]);
}
