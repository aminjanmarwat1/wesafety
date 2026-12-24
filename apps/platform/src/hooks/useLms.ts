import { useMemo } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { lmsApi, type LmsSettingsInput } from "@/api/lms";

/** External LMS integration: settings (Super Admin), course mapping, enrollment sync, log. */

const KEY = "lms";

function view<T>(q: {
  data: T | undefined;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  isFetching: boolean;
  refetch: () => unknown;
}) {
  return {
    data: q.data,
    loading: q.isPending,
    error: q.isError,
    errorValue: q.error,
    fetching: q.isFetching,
    refetch: () => void q.refetch(),
  };
}

export function useLmsSettings(enabled = true) {
  return view(
    useQuery({ queryKey: [KEY, "settings"], queryFn: lmsApi.settings, enabled, retry: false }),
  );
}

export function useLmsOverview() {
  return view(useQuery({ queryKey: [KEY, "overview"], queryFn: lmsApi.overview, retry: false }));
}

export function useLmsMappings() {
  return view(useQuery({ queryKey: [KEY, "mappings"], queryFn: lmsApi.mappings, retry: false }));
}

/** The LMS's own course list (live) — only fetched when asked for (the map dialog). */
export function useLmsCourses(search: string, enabled: boolean) {
  return view(
    useQuery({
      queryKey: [KEY, "courses", search],
      queryFn: () => lmsApi.courses(search),
      enabled,
      retry: false,
      placeholderData: keepPreviousData,
    }),
  );
}

export function useLmsEnrollments(status: string, search: string, page: number) {
  return view(
    useQuery({
      queryKey: [KEY, "enrollments", status, search, page],
      queryFn: () => lmsApi.enrollments(status, search, page),
      retry: false,
      placeholderData: keepPreviousData,
    }),
  );
}

export function useLmsLog(page: number) {
  return view(
    useQuery({
      queryKey: [KEY, "log", page],
      queryFn: () => lmsApi.log(page),
      retry: false,
      placeholderData: keepPreviousData,
    }),
  );
}

export function useLmsActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    async function run<T>(p: Promise<T>) {
      const r = await p;
      await qc.invalidateQueries({ queryKey: [KEY], refetchType: "all" });
      // Enrollment pages (both portals' caches) show the LMS sync status too.
      await Promise.all(
        ["enrollments", "admin-enrollments"].map((key) =>
          qc.invalidateQueries({ queryKey: [key], refetchType: "all" }),
        ),
      );
      return r;
    }
    return {
      saveSettings: (input: LmsSettingsInput) => run(lmsApi.saveSettings(input)),
      testConnection: () => run(lmsApi.testConnection()),
      map: (courseId: number, lmsCourseId: string, confirm = false) =>
        run(lmsApi.map(courseId, lmsCourseId, confirm)),
      unmap: (courseId: number, confirm = false) => run(lmsApi.unmap(courseId, confirm)),
      syncCourses: () => run(lmsApi.syncCourses()),
      syncEnrollments: () => run(lmsApi.syncEnrollments()),
      retry: (enrollmentCode: string, confirm = false) =>
        run(lmsApi.retry(enrollmentCode, confirm)),
    };
  }, [qc]);
}
