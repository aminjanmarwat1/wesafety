import type { CustomerStatus, CustomerType, EnrollmentStatus, PaymentStatus } from "@/api/sales";

type Tone = "success" | "warning" | "danger" | "info" | "neutral";

/** What the customer action sheet is showing. */
export type CustomerAction = "edit" | "order" | "enroll" | "followup";

/**
 * The permission each action's API route requires (routes/api.php, /api/sales/*), so a button shows
 * only when the role may use it (Stage 1.3.4). UI only — the API refuses the request either way.
 */
export const CUSTOMER_ACTION_PERMISSION: Record<CustomerAction, string> = {
  edit: "customers.edit",
  order: "orders.create",
  enroll: "enrollments.create",
  followup: "leads.edit",
};

export const CUSTOMER_STATUS: Record<CustomerStatus, { label: string; tone: Tone }> = {
  active: { label: "Active", tone: "success" },
  inactive: { label: "Inactive", tone: "neutral" },
};

export const CUSTOMER_TYPE: Record<CustomerType, string> = {
  new: "New",
  repeat: "Repeat",
};

export const ENROLLMENT_STATUS: Record<EnrollmentStatus, { label: string; tone: Tone }> = {
  awaiting: { label: "Awaiting batch", tone: "warning" },
  upcoming: { label: "Upcoming", tone: "info" },
  in_progress: { label: "In progress", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  suspended: { label: "Suspended", tone: "warning" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export const PAYMENT: Record<PaymentStatus, { label: string; tone: Tone }> = {
  paid: { label: "Paid", tone: "success" },
  partial: { label: "Instalments", tone: "warning" },
  pending: { label: "Awaiting payment", tone: "info" },
  refunded: { label: "Refunded", tone: "danger" },
};

/** "Mon, 05 Oct 2026". */
export const batchLabel = (day: string) => {
  const [y = 1970, m = 1, d = 1] = day.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

export const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

export type CustomerTab = "overview" | "courses" | "orders" | "activity" | "follow-ups";
export const CUSTOMER_TABS: { value: CustomerTab; label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "courses", label: "Courses" },
  { value: "orders", label: "Orders" },
  { value: "activity", label: "Activity" },
  { value: "follow-ups", label: "Follow-ups" },
];
