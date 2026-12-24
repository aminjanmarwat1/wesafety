import { useMemo } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  moodleApi,
  type MoodleCapabilityInput,
  type MoodleCapabilityKey,
  type MoodleConnectionInput,
  type MoodleEnrolmentFilter,
  type MoodleMappingInput,
  type MoodleProgressState,
  type MoodleReportsInput,
} from "@/api/moodle";

/** Moodle integration foundation (Stage L1) — Super Admin only. */

const KEY = ["lms", "moodle"] as const;
const REPORTING_KEY = ["lms", "moodle", "reporting"] as const;
const COURSES_KEY = ["lms", "moodle", "courses"] as const;

export function useMoodleIntegration(enabled = true) {
  const q = useQuery({ queryKey: KEY, queryFn: moodleApi.get, enabled, retry: false });
  return {
    data: q.data,
    loading: q.isPending,
    error: q.isError,
    refetch: () => void q.refetch(),
  };
}

export function useMoodleActions() {
  const qc = useQueryClient();
  return useMemo(() => {
    async function run<T>(p: Promise<T>) {
      const r = await p;
      // The LMS sync log tab shows Moodle entries too.
      await qc.invalidateQueries({ queryKey: ["lms"], refetchType: "all" });
      return r;
    }
    // Stage L4: a refused mapping or lookup can still have updated the server's catalogue copy (the live check
    // records what Moodle answered, e.g. a course hidden since the last refresh), so refresh after failures too.
    async function runSettled<T>(p: Promise<T>) {
      try {
        return await p;
      } finally {
        await qc.invalidateQueries({ queryKey: ["lms"], refetchType: "all" });
      }
    }
    return {
      saveConnection: (input: MoodleConnectionInput) => run(moodleApi.saveConnection(input)),
      test: () => run(moodleApi.test()),
      saveCapability: (key: MoodleCapabilityKey, input: MoodleCapabilityInput) =>
        run(moodleApi.saveCapability(key, input)),
      testCapability: (key: MoodleCapabilityKey) => run(moodleApi.testCapability(key)),
      // Stage L3 — Moodle Analytics set-up and manual sync.
      saveReports: (input: MoodleReportsInput) => run(moodleApi.saveReports(input)),
      sync: () => run(moodleApi.sync()),
      // Stage L4 — Moodle courses (read-only towards Moodle; nothing here enrols anyone).
      refreshCatalogue: () => runSettled(moodleApi.refreshCatalogue()),
      lookupCourse: (id: number) => runSettled(moodleApi.lookupCourse(id)),
      createMapping: (input: { platformCourseId: number; moodleCourseId: number; note?: string | null }) =>
        runSettled(moodleApi.createMapping(input)),
      updateMapping: (id: number, input: MoodleMappingInput) => runSettled(moodleApi.updateMapping(id, input)),
      saveInspection: (confirmed: boolean) => run(moodleApi.saveInspection(confirmed)),
      inspect: (input: { moodleUserId: number; moodleCourseId: number }) => run(moodleApi.inspect(input)),
      // Stage L5 — enrolment operations. Refresh after a refusal too: the server records blocked / refused attempts.
      saveEnrolmentSettings: (roleId: number | null) =>
        runSettled(moodleApi.saveEnrolmentSettings(roleId)),
      prepareEnrolment: (input: { enrollmentId: number; moodleUserId: number }) =>
        runSettled(moodleApi.prepareEnrolment(input)),
      validateEnrolment: (id: number) => runSettled(moodleApi.validateEnrolment(id)),
      executeEnrolment: (id: number) => runSettled(moodleApi.executeEnrolment(id)),
      reconcileEnrolment: (id: number) => runSettled(moodleApi.reconcileEnrolment(id)),
      // Stage L6 — Moodle learner progress (read-only towards Moodle). A refused sync is still recorded on the server.
      syncProgress: () => runSettled(moodleApi.syncProgress()),
      saveProgressSettings: (days: number) => runSettled(moodleApi.saveProgressSettings(days)),
      createProgressLink: (input: { studentId: number; moodleUserId: number }) =>
        runSettled(moodleApi.createProgressLink(input)),
      deleteProgressLink: (id: number) => runSettled(moodleApi.deleteProgressLink(id)),
    };
  }, [qc]);
}

/** Stage L3 — Moodle Analytics (Super Admin only): the last successful snapshot, last sync and set-up. */
export function useMoodleReporting(enabled = true) {
  const q = useQuery({ queryKey: REPORTING_KEY, queryFn: moodleApi.reporting, enabled, retry: false });
  return {
    data: q.data,
    loading: q.isPending,
    error: q.isError,
    refreshing: q.isFetching && !q.isPending,
    refetch: () => void q.refetch(),
  };
}

/** Stage L4 — Moodle courses (Super Admin only): gate, catalogue state, mappings, inspection settings. */
export function useMoodleCourses(enabled = true) {
  const q = useQuery({ queryKey: COURSES_KEY, queryFn: moodleApi.courses, enabled, retry: false });
  return { data: q.data, loading: q.isPending, error: q.isError, refetch: () => void q.refetch() };
}

/** Stage L4 — search the platform's copy of the Moodle course catalogue (never Moodle itself). */
export function useMoodleCatalogue(search: string, availableOnly: boolean) {
  const q = useQuery({
    queryKey: [...COURSES_KEY, "catalogue", search, availableOnly],
    queryFn: () => moodleApi.catalogue(search, availableOnly),
    placeholderData: keepPreviousData,
    retry: false,
  });
  return { data: q.data, loading: q.isPending, error: q.isError, refetch: () => void q.refetch() };
}

/** Stage L5 — Moodle enrolment operations (Super Admin only): switch status, role, requests and their history. */
export function useMoodleEnrolments(filter: MoodleEnrolmentFilter, enabled = true) {
  const q = useQuery({
    queryKey: ["lms", "moodle", "enrolments", filter],
    queryFn: () => moodleApi.enrolments(filter),
    placeholderData: keepPreviousData,
    enabled,
    retry: false,
  });
  return { data: q.data, loading: q.isPending, error: q.isError, refetch: () => void q.refetch() };
}

/**
 * Stage L6 — Moodle learner progress (Super Admin only). Each load is recorded on the server as a view, so it is not
 * refetched on window focus.
 */
export function useMoodleProgress(filter: MoodleProgressState | "", enabled = true) {
  const q = useQuery({
    queryKey: ["lms", "moodle", "progress", filter],
    queryFn: () => moodleApi.progress(filter),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    enabled,
    retry: false,
  });
  return { data: q.data, loading: q.isPending, error: q.isError, refetch: () => void q.refetch() };
}

/** Stage L7: Moodle integration status (readiness, blockers, monitoring, audit). Read-only. */
export function useMoodleStatus(enabled = true) {
  const q = useQuery({
    queryKey: ["lms", "moodle", "status"],
    queryFn: () => moodleApi.status(),
    refetchOnWindowFocus: false,
    enabled,
    retry: false,
  });
  return { data: q.data, loading: q.isPending, error: q.isError, refetch: () => void q.refetch() };
}
