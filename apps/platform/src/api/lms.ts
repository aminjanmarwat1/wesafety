/**
 * External LMS integration (/api/lms/*). The LMS owns course content, learning progress and
 * completion; TST maps its courses to LMS courses and keeps each paid enrollment's LMS counterpart
 * in step. The browser never talks to the LMS and never sees the API key — only whether one is
 * stored and its last 4 characters.
 */
import { http } from "./client";

export interface LmsProviderOption {
  key: string;
  label: string;
  /** False while the provider has no adapter (e.g. waiting for its API documentation). */
  adapter: boolean;
}

export interface LmsSettings {
  provider: string;
  providers: LmsProviderOption[];
  adapterAvailable: boolean;
  baseUrl: string | null;
  hasApiKey: boolean;
  maskedApiKey: string | null;
  /** False when the stored key can't be decrypted with the server key (re-enter it). */
  keyReadable: boolean | null;
  /** The server has its encryption key (LMS_ENCRYPTION_KEY) — needed to store an API key. */
  encryptionReady: boolean;
  enabled: boolean;
  configured: boolean;
  lastTest: { at: string; ok: boolean; message: string } | null;
  updatedAt: string | null;
}

export interface LmsSettingsInput {
  provider: string;
  baseUrl: string;
  /** Blank keeps the stored key. */
  apiKey?: string;
  enabled: boolean;
}

/** "unknown": an enroll request may have reached the LMS unconfirmed — verify in the LMS before retrying. */
export type LmsSyncStatus =
  "pending" | "processing" | "enrolled" | "unenrolled" | "failed" | "not_mapped" | "unknown";

export interface LmsEnrollmentSync {
  status: LmsSyncStatus;
  externalRef: string;
  lmsCourseId: string | null;
  lmsUserId: string | null;
  attempts: number;
  lastError: string | null;
  lastAttemptAt: string | null;
  syncedAt: string | null;
}

export interface LmsOverview {
  enabled: boolean;
  configured: boolean;
  provider: string;
  providerLabel: string;
  adapterAvailable: boolean;
  lastTest: LmsSettings["lastTest"];
  courses: { total: number; mapped: number };
  enrollments: Record<string, number>;
}

export interface LmsCourse {
  id: string;
  title: string;
  status: string | null;
  url: string | null;
  mappedTo: { code: string; title: string } | null;
}

export interface LmsMapping {
  courseId: number;
  code: string;
  title: string;
  status: string;
  activeEnrollments: number;
  lmsEnrolled: number;
  mapping: {
    lmsCourseId: string;
    title: string | null;
    status: string | null;
    url: string | null;
    lastSyncedAt: string | null;
    syncStatus: "ok" | "failed" | "missing";
    syncError: string | null;
  } | null;
}

export interface LmsEnrollmentRow extends LmsEnrollmentSync {
  enrollment: string;
  enrollmentStatus: string;
  student: { id: string; name: string };
  course: { code: string; title: string };
}

export interface LmsEnrollmentList {
  items: LmsEnrollmentRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  counts: Record<string, number>;
}

export interface LmsLogEntry {
  id: number;
  operation: string;
  entityType: string | null;
  entityId: string | null;
  status: "ok" | "failed" | "skipped";
  message: string | null;
  actor: string;
  at: string;
}

export interface LmsLogPage {
  items: LmsLogEntry[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

const enc = encodeURIComponent;

export const lmsApi = {
  /** Super Admin only. */
  settings: () => http.get<LmsSettings>("/api/lms/settings"),
  saveSettings: (input: LmsSettingsInput) => http.put<LmsSettings>("/api/lms/settings", input),
  testConnection: () =>
    http.post<{ ok: boolean; message: string; settings: LmsSettings }>("/api/lms/test-connection"),

  overview: () => http.get<LmsOverview>("/api/lms/overview"),
  courses: (search = "") => http.get<{ items: LmsCourse[] }>("/api/lms/courses", { search }),
  mappings: () => http.get<{ items: LmsMapping[] }>("/api/lms/mappings"),
  map: (courseId: number, lmsCourseId: string, confirm = false) =>
    http.put<LmsMapping>(`/api/lms/courses/${courseId}/mapping`, { lmsCourseId, confirm }),
  unmap: (courseId: number, confirm = false) =>
    http.delete<{ courseId: number; mapping: null }>(
      `/api/lms/courses/${courseId}/mapping${confirm ? "?confirm=1" : ""}`,
    ),
  syncCourses: () =>
    http.post<{ ok: number; missing: number; failed: number; items: LmsMapping[] }>(
      "/api/lms/courses/sync",
    ),

  enrollments: (status = "problems", search = "", page = 1) =>
    http.get<LmsEnrollmentList>("/api/lms/enrollments", { status, search, page }),
  syncEnrollments: () =>
    http.post<{ checked: number; enrolled: number; failed: number; not_mapped: number }>(
      "/api/lms/enrollments/sync",
    ),
  /** `confirm`: staff checked the LMS and the learner is NOT enrolled there (required for "unknown"). */
  retry: (enrollmentCode: string, confirm = false) =>
    http.post<{ enrollment: string; sync: LmsEnrollmentSync | null }>(
      `/api/lms/enrollments/${enc(enrollmentCode)}/retry`,
      confirm ? { confirm: true } : undefined,
    ),
  log: (page = 1) => http.get<LmsLogPage>("/api/lms/log", { page }),
};
