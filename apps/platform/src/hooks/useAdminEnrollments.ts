import { useMemo } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/api/client";
import {
  enrollmentsApi,
  type CreateEnrollmentPayload,
  type UpdateEnrollmentPayload,
} from "@/api/enrollments";
import type {
  EnrollmentListQuery,
  EnrollmentListResult,
} from "@/components/admin/enrollments/enrollmentTypes";
import type { MockScenario } from "@/services/adminDashboardApi";

/** Pages read and change enrollments only through these hooks (Core PHP API via src/api/enrollments.ts). */

export function useEnrollmentsList(query: EnrollmentListQuery, scenario: MockScenario = "default") {
  const result = useQuery({
    queryKey: ["admin-enrollments", "list", query, scenario],
    queryFn: async (): Promise<EnrollmentListResult> => {
      // `?mock=error|empty` still previews those states without touching the data.
      if (scenario === "error") throw new Error("Preview of the error state.");
      const list = await enrollmentsApi.list({
        q: query.search.trim() || undefined,
        status: query.status === "all" ? undefined : query.status,
        course: query.courseId === "all" ? undefined : query.courseId,
        intake: query.intake === "all" ? undefined : query.intake,
        sort: query.sort,
        dir: query.dir,
        page: query.page,
        per_page: query.pageSize,
      });
      return {
        items: scenario === "empty" ? [] : list.items,
        total: scenario === "empty" ? 0 : list.pagination.total,
        page: list.pagination.page,
        pageCount: list.pagination.totalPages,
        stats: list.stats,
      };
    },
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

export function useEnrollment(id: string) {
  const result = useQuery({
    queryKey: ["admin-enrollments", "detail", id],
    queryFn: async () => {
      try {
        return await enrollmentsApi.get(id);
      } catch (e) {
        // A missing enrollment is "not found", not an error state.
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
    retry: false,
  });
  return {
    data: result.data,
    loading: result.isPending,
    error: result.isError,
    refetch: () => void result.refetch(),
  };
}

/** Courses, trainers, intakes and sources for the forms and filters. */
export function useEnrollmentOptions(enabled = true) {
  const result = useQuery({
    queryKey: ["admin-enrollments", "options"],
    queryFn: enrollmentsApi.options,
    staleTime: 60_000,
    enabled,
  });
  return { data: result.data, loading: result.isPending && enabled, error: result.isError };
}

/** Server-side student search for the "Select student" picker. */
export function useEnrollmentStudentSearch(q: string, enabled: boolean) {
  const result = useQuery({
    queryKey: ["admin-enrollments", "student-options", q],
    queryFn: () => enrollmentsApi.studentOptions(q),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });
  return { data: result.data, loading: result.isPending && enabled, fetching: result.isFetching };
}

/**
 * Every enrollment change. Students and Courses show enrollments too, so their caches (in
 * both portals) are refreshed after each change.
 */
export function useEnrollmentMutations() {
  const queryClient = useQueryClient();
  return useMemo(() => {
    async function run<R>(request: Promise<R>): Promise<R> {
      const result = await request;
      await Promise.all(
        ["admin-enrollments", "enrollments", "admin-students", "students", "admin-courses", "courses"].map(
          (key) => queryClient.invalidateQueries({ queryKey: [key], refetchType: "all" }),
        ),
      );
      return result;
    }
    return {
      create: (body: CreateEnrollmentPayload) => run(enrollmentsApi.create(body)),
      update: (id: string, body: UpdateEnrollmentPayload) => run(enrollmentsApi.update(id, body)),
      activate: (id: string) => run(enrollmentsApi.activate(id)),
      suspend: (id: string, reason?: string) => run(enrollmentsApi.suspend(id, reason)),
      complete: (id: string) => run(enrollmentsApi.complete(id)),
      cancel: (id: string, reason: string) => run(enrollmentsApi.cancel(id, reason)),
    };
  }, [queryClient]);
}
