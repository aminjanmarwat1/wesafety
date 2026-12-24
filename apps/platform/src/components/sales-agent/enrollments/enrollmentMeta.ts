import type { EnrollmentStage } from "@/api/sales";

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

export const ENROLLMENT_STAGES: EnrollmentStage[] = [
  "pending",
  "upcoming",
  "active",
  "completed",
  "suspended",
];

export const STAGE: Record<EnrollmentStage, { label: string; tone: Tone; hint: string }> = {
  pending: { label: "Pending", tone: "warning", hint: "Needs payment or a proposed start date" },
  upcoming: {
    label: "Starting soon",
    tone: "info",
    hint: "Start date proposed; LMS schedule not verified",
  },
  active: { label: "In progress", tone: "info", hint: "Proposed start date reached" },
  // Commercial completion only — certificates are issued by the LMS, not confirmed here.
  completed: { label: "Completed", tone: "success", hint: "Commercial enrollment completed" },
  suspended: { label: "Suspended", tone: "warning", hint: "Paused by TST staff" },
  cancelled: { label: "Cancelled", tone: "neutral", hint: "No longer active" },
};

export const shortDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
