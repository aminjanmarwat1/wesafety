import type { LmsSyncStatus } from "@/api/lms";

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

export const LMS_SYNC: Record<LmsSyncStatus, { label: string; tone: Tone; hint: string }> = {
  enrolled: {
    label: "Enrolled in LMS",
    tone: "success",
    hint: "The learner can start the course.",
  },
  pending: { label: "Waiting", tone: "info", hint: "Queued for the LMS." },
  processing: { label: "Sending", tone: "info", hint: "Being sent to the LMS now." },
  failed: { label: "Failed", tone: "danger", hint: "The LMS call failed — retry it." },
  not_mapped: {
    label: "Course not mapped",
    tone: "warning",
    hint: "Map the course to an LMS course, then retry.",
  },
  unenrolled: { label: "Removed from LMS", tone: "neutral", hint: "Access removed in the LMS." },
  unknown: {
    label: "Needs verification",
    tone: "danger",
    hint: "The LMS may already have this enrollment. Check the LMS before retrying.",
  },
};

/** Shown before resending an enrollment whose earlier attempt may already have reached the LMS. */
export const LMS_VERIFY_MESSAGE =
  "An earlier attempt may already have enrolled this learner in the LMS without TST receiving the answer. Check the learner's courses in the LMS first. Retry only if they are NOT enrolled there — otherwise the LMS could end up with a duplicate enrollment.";

export const LMS_STATUS_FILTERS: { value: string; label: string }[] = [
  { value: "problems", label: "Needs attention" },
  { value: "unknown", label: "Needs verification" },
  { value: "failed", label: "Failed" },
  { value: "not_mapped", label: "Course not mapped" },
  { value: "pending", label: "Waiting" },
  { value: "enrolled", label: "Enrolled" },
  { value: "unenrolled", label: "Removed" },
  { value: "all", label: "All" },
];

export const LMS_OPERATION: Record<string, string> = {
  settings_updated: "Settings changed",
  test_connection: "Connection test",
  list_courses: "Read LMS courses",
  map_course: "Course mapped",
  unmap_course: "Mapping removed",
  sync_course: "Course synced",
  sync_courses: "Course sync",
  link_user: "Learner linked",
  create_user: "LMS user created",
  enroll: "Enrollment",
  unenroll: "Unenrollment",
  sync_enrollments: "Enrollment sync",
};
