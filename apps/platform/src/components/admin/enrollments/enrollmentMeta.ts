import type { EnrollmentStatus } from "./enrollmentTypes";

export const ENROLLMENT_PAGE_SIZES = [10, 25, 50] as const;

export const ENROLLMENT_STATUS_META: Record<
  EnrollmentStatus,
  { label: string; className: string; dot: string; bar: string }
> = {
  active: {
    label: "Active",
    className: "bg-info-soft text-info border-info/20",
    dot: "bg-info",
    bar: "bg-primary",
  },
  pending: {
    label: "Pending",
    className: "bg-warning-soft text-warning-foreground border-warning/25",
    dot: "bg-warning",
    bar: "bg-warning",
  },
  suspended: {
    label: "Suspended",
    className:
      "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800",
    dot: "bg-orange-500",
    bar: "bg-orange-400",
  },
  completed: {
    label: "Completed",
    className: "bg-success-soft text-success border-success/20",
    dot: "bg-success",
    bar: "bg-success",
  },
  cancelled: {
    label: "Cancelled",
    className: "bg-muted text-muted-foreground border-border",
    dot: "bg-muted-foreground",
    bar: "bg-muted-foreground/50",
  },
};

export const ENROLLMENT_STATUSES = Object.keys(ENROLLMENT_STATUS_META) as EnrollmentStatus[];

export const CANCEL_ENROLLMENT_REASONS = [
  "Requested by student",
  "Payment not received",
  "Moved to a later intake",
  "Did not meet entry requirements",
  "Other",
];

/** Which actions the lifecycle allows from each status (the API enforces the same rules). */
export const canSuspend = (status: EnrollmentStatus) => status === "active";
export const canComplete = (status: EnrollmentStatus) => status === "active";
export const canCancel = (status: EnrollmentStatus) =>
  status === "pending" || status === "active" || status === "suspended";
export const canActivate = (status: EnrollmentStatus) =>
  status === "pending" || status === "suspended" || status === "cancelled";
export const activateLabel = (status: EnrollmentStatus) =>
  status === "suspended" ? "Resume" : status === "cancelled" ? "Reactivate" : "Activate";
