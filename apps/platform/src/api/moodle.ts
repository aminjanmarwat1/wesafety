/**
 * Moodle integration (/api/lms/moodle*, Stages L1–L7) — Super Admin only. The browser never talks to Moodle
 * and never receives a token: only whether one is stored, its last 4 characters and its state. Tokens are sent once,
 * when saved, and are not kept in the page afterwards.
 */
import { http } from "./client";

export type MoodleCapabilityKey =
  | "contact_subscription"
  | "learner_lookup"
  | "course_enrolment"
  | "kpi_reporting"
  | "wesafety_reporting"
  | "progress_tracking";

export interface MoodleTestResult {
  at: string;
  ok: boolean;
  message: string | null;
}

/** One named check of a connection or capability test (Stage L2). */
export interface MoodleCheck {
  id: string;
  scope: "connection" | "capability";
  label: string;
  status: "pass" | "warn" | "fail" | "skip" | "info";
  message: string;
}

/** What the last test found about a token — never the token itself. */
export type MoodleTokenState =
  | "none"
  | "unreadable"
  | "untested"
  | "valid"
  | "invalid"
  | "refused"
  | "account_blocked"
  | "unverified";

/** The Moodle service account a token belongs to (from core_webservice_get_site_info). */
export interface MoodleAccount {
  username: string;
  userId: number | null;
  isSiteAdmin: boolean;
}

export type MoodleCapabilityProblem =
  | "connection"
  | "missing_functions"
  | "missing_permission"
  | "too_privileged"
  | "probe_failed"
  | "blocked";

export interface MoodleCapability {
  key: MoodleCapabilityKey;
  label: string;
  description: string;
  enabled: boolean;
  /** False when the capability can't be tested safely (contact subscription), so it can't be enabled. */
  testable: boolean;
  blockedReason: string | null;
  hasOwnToken: boolean;
  /** Stage L7 (D9): this capability must use its own token, never the connection token. */
  ownTokenRequired: boolean;
  maskedToken: string | null;
  ownTokenReadable: boolean | null;
  requiredFunctions: string[];
  missingFunctions: string[];
  excessFunctions: string[];
  lastTest: MoodleTestResult | null;
  enabledAt: string | null;
  canEnable: boolean;
  cannotEnableReason: string | null;
  /** True for kpi_reporting (Stage L3, Moodle Analytics) and course_enrolment (Stage L4, read-only Moodle courses). */
  inUse: boolean;
  /** Stage L2: the checks of this capability's own last test. */
  checks: MoodleCheck[];
  problem: MoodleCapabilityProblem | null;
  lastErrorcode: string | null;
  /** Own token only (null when it uses the connection token). */
  tokenState: MoodleTokenState | null;
  account: MoodleAccount | null;
  siteRelease: string | null;
  functionsAvailable: number | null;
  /** The read-only permission probe, what it proves and what it can't. */
  probe: { function: string; proves: string; limits: string } | null;
}

export type MoodleConnectionStatus =
  | "not_configured"
  | "token_unreadable"
  | "not_tested"
  | "connected"
  | "auth_failed"
  | "failed";

export interface MoodleIntegration {
  /** The server-wide switch LMS_INTEGRATION_ALLOWED. While false nothing is sent to Moodle. */
  integrationAllowed: boolean;
  encryptionReady: boolean;
  connection: {
    status: MoodleConnectionStatus;
    baseUrl: string | null;
    hasToken: boolean;
    maskedToken: string | null;
    tokenReadable: boolean | null;
    expectedVersion: string | null;
    siteRelease: string | null;
    siteVersion: string | null;
    versionMatches: boolean | null;
    functionsAvailable: number;
    lastTest: MoodleTestResult | null;
    lastSuccessAt: string | null;
    updatedAt: string | null;
    /** Stage L2 */
    tokenState: MoodleTokenState;
    account: MoodleAccount | null;
    siteName: string | null;
    siteUrlReported: string | null;
    versionSupport: {
      status: "supported" | "security_ended" | "too_old" | "newer" | "unknown";
      branch: string | null;
      securityEnds: string | null;
      message: string;
    } | null;
    functions: string[];
    checks: MoodleCheck[];
    failedCheck: string | null;
    lastErrorcode: string | null;
  };
  capabilities: MoodleCapability[];
  lastSync: {
    operation: string;
    capability: string;
    status: "ok" | "failed" | "skipped";
    message: string | null;
    at: string;
  } | null;
  errors: {
    last24h: number;
    last7d: number;
    recent: {
      at: string;
      capability: string;
      operation: string;
      errorcode: string | null;
      message: string | null;
    }[];
  };
  health: { at: string; capability: string; ok: boolean; latencyMs: number | null; message: string | null }[];
  retention: { syncLogDays: number; healthDays: number };
}

export interface MoodleConnectionInput {
  baseUrl: string;
  /** Blank keeps the stored token. */
  token?: string;
  removeToken?: boolean;
  expectedVersion?: string;
}

export interface MoodleCapabilityInput {
  enabled?: boolean;
  token?: string;
  removeToken?: boolean;
}

export type MoodleTestResponse = {
  ok: boolean;
  message: string;
  sent: boolean;
  checks?: MoodleCheck[];
  settings: MoodleIntegration;
};

// ---------------------------------------------------------------------------
// Stage L3 — Moodle Analytics: read-only aggregate totals (Super Admin only). The server reads Moodle; the page only
// ever receives validated counts. Never a learner name, email address or ID.
// ---------------------------------------------------------------------------

export type MoodleMetricKey =
  | "learners_total"
  | "learners_active"
  | "learners_suspended"
  | "courses_total"
  | "courses_active"
  | "courses_inactive"
  | "enrolments_total"
  | "completions_total";

export type MoodleMetricFamily = "learners" | "courses" | "enrolments" | "completions";

/** ok = a validated count (0 is a real value); not_configured / not_verified = unavailable (value null). */
export interface MoodleMetricValue {
  key: MoodleMetricKey;
  label: string;
  family: MoodleMetricFamily;
  status: "ok" | "not_configured" | "not_verified";
  value: number | null;
  reportId: number | null;
  message: string | null;
}

export interface MoodleReportCheck {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail" | "skip";
  message: string;
}

export interface MoodleSyncRun {
  id: number;
  status: "succeeded" | "failed";
  trigger: string;
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  requests: number;
  retries: number;
  message: string | null;
  errorcode: string | null;
  /** Last sync only. A failed sync keeps statuses and messages, never values. */
  metrics?: {
    key: MoodleMetricKey;
    label: string;
    status: "ok" | "not_configured" | "not_verified" | "failed" | "skipped" | null;
    reportId: number | null;
    problem: string | null;
    message: string | null;
  }[];
  checks?: MoodleReportCheck[];
}

export interface MoodleReporting {
  source: { label: string; siteUrl: string | null; siteName: string | null };
  integrationAllowed: boolean;
  capability: {
    key: "kpi_reporting";
    label: string;
    enabled: boolean;
    lastTest: { at: string | null; ok: boolean } | null;
  };
  canSync: boolean;
  cannotSyncReason: string | null;
  running: { id: number; startedAt: string | null } | null;
  /** The last SUCCESSFUL sync. A failed sync never replaces it. */
  snapshot: {
    syncId: number;
    capturedAt: string | null;
    period: { type: "as_at"; start: string | null; end: string | null };
    siteUrl: string | null;
    siteRelease: string | null;
    metrics: MoodleMetricValue[];
    checks: MoodleReportCheck[];
  } | null;
  lastSync: MoodleSyncRun | null;
  history: MoodleSyncRun[];
  reports: {
    key: MoodleMetricKey;
    label: string;
    family: MoodleMetricFamily;
    definition: string;
    sources: { class: string; name: string }[];
    reportId: number | null;
    requiresConfirmation: boolean;
    confirmed: boolean;
    confirmedAt: string | null;
  }[];
  limits: { attempts: number; timeoutSeconds: number; retryDelayMs: number; budgetSeconds: number };
}

export interface MoodleReportsInput {
  reports: Partial<Record<MoodleMetricKey, number | null>>;
  completionsConfirmed?: boolean;
}

export type MoodleSyncResponse = {
  ok: boolean;
  started: boolean;
  syncId?: number;
  message: string;
  reporting: MoodleReporting;
};

// Stage L4 — Moodle courses: catalogue, course mapping, read-only enrolment inspection (Super Admin only).

export type MoodleCourseState =
  | "available"
  | "hidden"
  | "ended"
  | "unverified"
  | "missing"
  | "site"
  | "not_in_catalogue";

/** One course from the copy of the Moodle catalogue: only what mapping needs. */
export interface MoodleCatalogueCourse {
  id: number;
  fullname: string;
  shortname: string;
  categoryId: number | null;
  categoryName: string | null;
  visible: boolean | null;
  startDate: string | null;
  endDate: string | null;
  detailsVerified: boolean;
  present: boolean;
  state: MoodleCourseState;
  mappable: boolean;
  stateMessage: string;
  lastSeenAt: string | null;
  mappedBy: { platformCourseId: number; code: string; title: string } | null;
}

export interface MoodleCourseMapping {
  id: number;
  platformCourse: { id: number; code: string; title: string; status: string };
  moodleCourse: {
    id: number;
    fullname: string | null;
    shortname: string | null;
    state: MoodleCourseState;
    stateMessage: string;
    lastSeenAt: string | null;
  };
  status: "active" | "inactive";
  needsAttention: boolean;
  verifiedAt: string | null;
  note: string | null;
  createdBy: string | null;
  createdAt: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
  deactivatedBy: string | null;
  deactivatedAt: string | null;
  history: {
    action: "created" | "changed" | "deactivated" | "reactivated";
    from: number | null;
    to: number | null;
    note: string | null;
    by: string | null;
    at: string | null;
  }[];
}

export interface MoodleCourses {
  integrationAllowed: boolean;
  capability: {
    key: "course_enrolment";
    label: string;
    enabled: boolean;
    lastTest: { at: string | null; ok: boolean } | null;
    canUse: boolean;
    cannotUseReason: string | null;
    missingFunctions: string[];
    functions: string[];
  };
  site: { url: string | null; name: string | null };
  catalogue: {
    refreshedAt: string | null;
    ok: boolean | null;
    message: string | null;
    successAt: string | null;
    courses: number;
    missing: number;
  };
  mappings: MoodleCourseMapping[];
  platformCourses: { id: number; code: string; title: string; status: string; mappingId: number | null }[];
  inspection: {
    visibility: { confirmed: boolean; lapsed: boolean; at: string | null; by: string | null };
    pageSize: number;
    maxPages: number;
  };
  ownership: { owned: number; released: number };
}

export interface MoodleCatalogueResult {
  items: MoodleCatalogueCourse[];
  total: number;
  limit: number;
}

export type MoodleInspectionStatus = "EXISTING" | "NOT_FOUND" | "UNKNOWN";

/** A read-only enrolment inspection. Only NOT_FOUND could ever allow a (later, approved) enrolment. */
export interface MoodleInspection {
  started: boolean;
  status: MoodleInspectionStatus;
  state: "active" | "not_active" | "unclear" | null;
  mayEnrol: boolean;
  verified: boolean;
  message: string;
  warning: string | null;
  checks: { id: string; label: string; status: MoodleCheck["status"]; message: string }[];
  course: { id: number; fullname: string; shortname: string; separateGroups: boolean } | null;
  platformOwned: boolean;
  ownershipId: number | null;
  requests: number;
  retries: number;
  durationMs: number;
  at: string;
}

export interface MoodleMappingInput {
  moodleCourseId?: number;
  active?: boolean;
  note?: string | null;
}

/** Stage L5 — controlled enrolment execution. States of one enrolment request. */
export type MoodleEnrolmentState =
  | "pending"
  | "blocked"
  | "ready"
  | "submitting"
  | "succeeded"
  | "failed"
  | "uncertain"
  | "reconciled_enrolled";

export interface MoodleEnrolmentCheck {
  id: string;
  label: string;
  status: "pass" | "fail" | "skip" | "info";
  message: string;
  mandatory?: boolean;
}

export interface MoodleEnrolmentEvent {
  action: string;
  stateAfter: MoodleEnrolmentState;
  message: string | null;
  actor: string | null;
  at: string | null;
}

export interface MoodleEnrolmentRequest {
  id: number;
  /** The deterministic operation ID shared with the operation ledger and the ownership record. */
  operationId: string;
  state: MoodleEnrolmentState;
  /** A send that stopped without recording an outcome (treated as uncertain). */
  stale: boolean;
  learner: { id: number; code: string; name: string };
  enrollment: { id: number; code: string; status: string };
  order: { id: number; number: string | null } | null;
  course: { id: number; code: string; title: string };
  mapping: { id: number; status: string | null } | null;
  moodleUserId: number;
  moodleCourseId: number;
  attempts: number;
  checks: MoodleEnrolmentCheck[];
  message: string | null;
  ownershipId: number | null;
  preparedAt: string | null;
  preparedBy: string | null;
  validatedAt: string | null;
  lastAttemptAt: string | null;
  lastAttemptBy: string | null;
  moodleConfirmedAt: string | null;
  completedAt: string | null;
  reconciledAt: string | null;
  reconciledBy: string | null;
  updatedAt: string | null;
  canValidate: boolean;
  canExecute: boolean;
  canReconcile: boolean;
  reconcileAfter: string | null;
  events: MoodleEnrolmentEvent[] | null;
}

export interface MoodleEnrolmentCandidate {
  enrollmentId: number;
  enrollmentCode: string;
  learner: { id: number; code: string; name: string };
  course: { id: number; code: string; title: string };
  moodleCourseId: number;
  order: { id: number; number: string; status: string; paymentStatus: string } | null;
  liveRequestId: number | null;
}

export type MoodleEnrolmentFilter = MoodleEnrolmentState | "attention" | "";

export interface MoodleEnrolments {
  /** The server's enrolment execution switch (LMS_ENROLMENT_EXECUTION_ALLOWED): read-only here. */
  execution: {
    allowed: boolean;
    setting: string;
    /** Stage L7 (D7): sending also needs a verified atomic enrol function (none yet). */
    atomicAvailable: boolean;
    atomicMessage: string | null;
    canSend: boolean;
  };
  integrationAllowed: boolean;
  capability: { usable: boolean; message: string | null };
  connectionTest: { ok: boolean; at: string | null; fresh: boolean };
  role: { id: number | null; setAt: string | null; setBy: string | null };
  reconcileDelaySeconds: number;
  counts: Record<MoodleEnrolmentState, number>;
  filter: MoodleEnrolmentFilter | null;
  requests: MoodleEnrolmentRequest[];
  candidates: MoodleEnrolmentCandidate[];
}

export type MoodleEnrolmentOutcome = "succeeded" | "failed" | "uncertain";
export type MoodleReconcileOutcome =
  "succeeded" | "reconciled_enrolled" | "reconciled_not_enrolled" | "inconclusive";

// ---------------------------------------------------------------- Stage L6 — Moodle learner progress (read-only)

/** complete / incomplete: confirmed by Moodle. unavailable: Moodle has no completion data. unknown: not verified. */
export type MoodleProgressState = "complete" | "incomplete" | "unavailable" | "unknown";
export type MoodleProgressSyncStatus = "succeeded" | "partial" | "failed";

export interface MoodleProgressRow {
  id: number;
  learner: { id: number; code: string; name: string };
  enrollment: { id: number; code: string } | null;
  course: { id: number; code: string; title: string };
  moodleCourse: { id: number; name: string | null } | null;
  mappingStatus: string | null;
  moodleUserId: number | null;
  state: MoodleProgressState;
  /** true only for complete / incomplete (Moodle confirmed). */
  confirmed: boolean;
  reason: string | null;
  message: string | null;
  /** Moodle's own progress figure, only when Moodle supplied a usable one. */
  percentage: number | null;
  /** Always null: Moodle's web services provide no course completion date. */
  completionDate: null;
  stateAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  checkedAt: string | null;
}

export interface MoodleProgressSync {
  id: number;
  status: MoodleProgressSyncStatus;
  source: string;
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  siteRelease: string | null;
  rows: { total: number; read: number; failed: number; remaining: number };
  learnersRead: number;
  counts: Record<MoodleProgressState, number>;
  requests: number;
  retries: number;
  message: string | null;
  errorcode: string | null;
}

export interface MoodleLearnerLink {
  id: number;
  learner: { id: number; code: string; name: string };
  moodleUserId: number;
  verifyState: "unverified" | "verified" | "failed";
  verifyMessage: string | null;
  verifiedAt: string | null;
  checkedAt: string | null;
  createdBy: string | null;
  createdAt: string | null;
}

export interface MoodleProgress {
  source: {
    label: string;
    siteUrl: string | null;
    siteName: string | null;
    siteRelease: string | null;
  };
  integrationAllowed: boolean;
  capability: {
    key: string;
    enabled: boolean;
    lastTest: { at: string | null; ok: boolean } | null;
    functions: string[];
  };
  connectionTest: { ok: boolean; at: string | null; fresh: boolean };
  canSync: boolean;
  cannotSyncReason: string | null;
  cannotSyncCode: string | null;
  running: { id: number; startedAt: string | null } | null;
  maxLearners: number;
  /** Stage L7 (D13): hard limits per sync (configuration may only lower them). */
  limits: {
    maxLearners: number;
    timeLimitSeconds: number;
    hardMaxLearners: number;
    hardMaxSeconds: number;
  };
  counts: Record<MoodleProgressState, number>;
  scope: { total: number; stored: number };
  filter: MoodleProgressState | null;
  rows: MoodleProgressRow[];
  lastSync: MoodleProgressSync | null;
  lastSuccessfulSync: MoodleProgressSync | null;
  history: MoodleProgressSync[];
  links: MoodleLearnerLink[];
  unlinkedLearners: { id: number; code: string; name: string }[];
  retention: { days: number; setAt: string | null; setBy: string | null; min: number; max: number };
  access: { action: string; description: string; actor: string | null; at: string | null }[];
}

// ---------------------------------------------------------------- Stage L7 — integration status

export type MoodleReadiness = "ready" | "warning" | "blocked" | "not_verified";

export interface MoodleStatusCheck {
  label: string;
  status: "ok" | MoodleReadiness;
  message: string;
}

export interface MoodleStatusArea {
  key: "connection" | "reporting" | "mapping" | "enrolment" | "progress";
  label: string;
  status: MoodleReadiness;
  summary: string;
  stagingVerified: boolean;
  lastSuccessAt: string | null;
  checks: MoodleStatusCheck[];
}

export interface MoodleStatus {
  generatedAt: string;
  production: { status: MoodleReadiness; message: string };
  staging: { verified: string[]; setting: string; areas: string[] };
  site: {
    baseUrl: string | null;
    siteName: string | null;
    lastSuccessAt: string | null;
    tokenAgeDays: number | null;
    rotationDays: number;
  };
  version: {
    release: string | null;
    expected: string | null;
    matchesExpected: boolean | null;
    support: {
      status: string;
      branch: string | null;
      securityEnds: string | null;
      message: string;
    } | null;
    status: MoodleReadiness;
  };
  areas: MoodleStatusArea[];
  capabilities: {
    key: MoodleCapabilityKey;
    label: string;
    enabled: boolean;
    testable: boolean;
    inUse: boolean;
    hasOwnToken: boolean;
    ownTokenRequired: boolean;
    lastTest: { at: string; ok: boolean; message: string | null } | null;
    blockedReason: string | null;
    status: "on" | "off" | "unused" | "blocked";
  }[];
  monitoring: {
    failedLast24h: number;
    failedLast7d: number;
    recentFailures: {
      at: string | null;
      capability: string;
      operation: string;
      errorcode: string | null;
      message: string | null;
    }[];
    uncertainEnrolments: number;
    stalledEnrolments: number;
    unresolvedOperations: number;
    progressRowsWithErrors: number;
    runningSyncs: number;
    attention: boolean;
    health: {
      at: string | null;
      capability: string;
      ok: boolean;
      latencyMs: number | null;
      message: string | null;
    }[];
  };
  audit: { action: string; description: string; actor: string | null; at: string | null }[];
  requirements: { id: string; text: string; met: boolean }[];
  blockers: { area: string; label: string; message: string }[];
  retention: { syncLogDays: number; healthDays: number; progressDays: number };
}

export interface MoodleProgressSyncResponse {
  ok: boolean;
  started: boolean;
  status: MoodleProgressSyncStatus;
  syncId: number;
  message: string;
  progress: MoodleProgress;
}

export const moodleApi = {
  // Stage L7 — integration status and operational readiness (read-only; never contacts Moodle).
  status: () => http.get<MoodleStatus>("/api/lms/moodle/status"),
  // Stage L6 — Moodle learner progress (Super Admin only; read-only towards Moodle).
  progress: (state: MoodleProgressState | "") =>
    http.get<MoodleProgress>("/api/lms/moodle/progress", { state: state || undefined }),
  syncProgress: () => http.post<MoodleProgressSyncResponse>("/api/lms/moodle/progress/sync"),
  saveProgressSettings: (retentionDays: number) =>
    http.put<MoodleProgress>("/api/lms/moodle/progress/settings", { retentionDays }),
  createProgressLink: (input: { studentId: number; moodleUserId: number }) =>
    http.post<MoodleProgress>("/api/lms/moodle/progress/links", input),
  deleteProgressLink: (id: number) =>
    http.delete<MoodleProgress>(`/api/lms/moodle/progress/links/${id}`),
  // Stage L5 — controlled enrolment execution (Super Admin only; the server decides everything).
  enrolments: (state: MoodleEnrolmentFilter) =>
    http.get<MoodleEnrolments>("/api/lms/moodle/enrolments", { state: state || undefined }),
  saveEnrolmentSettings: (roleId: number | null) =>
    http.put<MoodleEnrolments>("/api/lms/moodle/enrolments/settings", { roleId }),
  prepareEnrolment: (input: { enrollmentId: number; moodleUserId: number }) =>
    http.post<{ created: boolean; request: MoodleEnrolmentRequest }>(
      "/api/lms/moodle/enrolments",
      input,
    ),
  validateEnrolment: (id: number) =>
    http.post<{ request: MoodleEnrolmentRequest }>(`/api/lms/moodle/enrolments/${id}/validate`),
  executeEnrolment: (id: number) =>
    http.post<{ outcome: MoodleEnrolmentOutcome; request: MoodleEnrolmentRequest }>(
      `/api/lms/moodle/enrolments/${id}/execute`,
    ),
  reconcileEnrolment: (id: number) =>
    http.post<{ outcome: MoodleReconcileOutcome; request: MoodleEnrolmentRequest }>(
      `/api/lms/moodle/enrolments/${id}/reconcile`,
    ),
  courses: () => http.get<MoodleCourses>("/api/lms/moodle/courses"),
  catalogue: (q: string, available: boolean) =>
    http.get<MoodleCatalogueResult>("/api/lms/moodle/courses/catalogue", {
      q: q || undefined,
      available: available ? "1" : undefined,
    }),
  refreshCatalogue: () =>
    http.post<{ ok: boolean; started: boolean; message: string; courses?: number }>(
      "/api/lms/moodle/courses/catalogue/refresh",
    ),
  lookupCourse: (moodleCourseId: number) =>
    http.post<{ course: MoodleCatalogueCourse }>("/api/lms/moodle/courses/catalogue/lookup", { moodleCourseId }),
  createMapping: (input: { platformCourseId: number; moodleCourseId: number; note?: string | null }) =>
    http.post<{ mapping: MoodleCourseMapping }>("/api/lms/moodle/courses/mappings", input),
  updateMapping: (id: number, input: MoodleMappingInput) =>
    http.put<{ mapping: MoodleCourseMapping }>(`/api/lms/moodle/courses/mappings/${id}`, input),
  saveInspection: (participantVisibilityConfirmed: boolean) =>
    http.put<MoodleCourses>("/api/lms/moodle/courses/inspection", { participantVisibilityConfirmed }),
  inspect: (input: { moodleUserId: number; moodleCourseId: number }) =>
    http.post<MoodleInspection>("/api/lms/moodle/courses/inspect", input),
  get: () => http.get<MoodleIntegration>("/api/lms/moodle"),
  reporting: () => http.get<MoodleReporting>("/api/lms/moodle/reporting"),
  saveReports: (input: MoodleReportsInput) =>
    http.put<MoodleReporting>("/api/lms/moodle/reporting/reports", input),
  sync: () => http.post<MoodleSyncResponse>("/api/lms/moodle/reporting/sync"),
  saveConnection: (input: MoodleConnectionInput) =>
    http.put<MoodleIntegration>("/api/lms/moodle/connection", input),
  test: () => http.post<MoodleTestResponse>("/api/lms/moodle/test"),
  saveCapability: (key: MoodleCapabilityKey, input: MoodleCapabilityInput) =>
    http.put<MoodleIntegration>(`/api/lms/moodle/capabilities/${key}`, input),
  testCapability: (key: MoodleCapabilityKey) =>
    http.post<MoodleTestResponse>(`/api/lms/moodle/capabilities/${key}/test`),
};
