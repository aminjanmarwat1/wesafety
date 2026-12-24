import { toast } from "sonner";
import type { DateRangeValue } from "@/lib/dateRange";
import type { CourseStatus, EnrollmentStatus, LmsState, OrderStatus } from "@/api/learner";

type Tone = "neutral" | "info" | "success" | "warning" | "danger";

/** Payment methods as the platform records them (OrderService::METHODS). */
export type PaymentMethod = "Card" | "Bank transfer" | "JazzCash" | "Easypaisa" | "Cash";
export const PAYMENT_METHODS: readonly PaymentMethod[] = [
  "Card",
  "Bank transfer",
  "JazzCash",
  "Easypaisa",
  "Cash",
];

/** Learner-facing payment statuses (from the Transactions API's source status). */
export type PaymentRecordStatus = "paid" | "pending" | "refunded" | "failed";
export const PAYMENT_RECORD_STATUSES: readonly PaymentRecordStatus[] = [
  "paid",
  "pending",
  "refunded",
  "failed",
];

export const ENROLLMENT_STATUSES: readonly EnrollmentStatus[] = [
  "active",
  "completed",
  "pending",
  "suspended",
  "cancelled",
];

export const ENROLLMENT_STATUS: Record<EnrollmentStatus, { label: string; tone: Tone }> = {
  active: { label: "Active", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  pending: { label: "Pending", tone: "warning" },
  suspended: { label: "Suspended", tone: "warning" },
  cancelled: { label: "Cancelled", tone: "danger" },
};

export const PAYMENT_STATUS: Record<
  "paid" | "awaiting" | "refunded" | "cancelled",
  { label: string; tone: Tone }
> = {
  paid: { label: "Paid", tone: "success" },
  awaiting: { label: "Awaiting payment", tone: "warning" },
  refunded: { label: "Refunded", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "danger" },
};

export const ORDER_STATUS: Record<OrderStatus, { label: string; tone: Tone }> = {
  paid: { label: "Paid", tone: "success" },
  pending: { label: "Pending", tone: "warning" },
  refunded: { label: "Refunded", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "danger" },
};

export const PAYMENT_RECORD_STATUS: Record<PaymentRecordStatus, { label: string; tone: Tone }> = {
  paid: { label: "Paid", tone: "success" },
  pending: { label: "Pending", tone: "warning" },
  refunded: { label: "Refunded", tone: "neutral" },
  failed: { label: "Failed", tone: "danger" },
};

/** Payments view: filters, as kept in the URL. */
export interface PaymentsState {
  q: string;
  status: PaymentRecordStatus | "all";
  method: string;
  date: DateRangeValue;
}

export const EMPTY_PAYMENT_FILTERS: PaymentsState = {
  q: "",
  status: "all",
  method: "all",
  date: { preset: "all" },
};

/** My Orders view: filters, as kept in the URL. */
export interface OrdersState {
  q: string;
  status: OrderStatus | "all";
  course: string;
  date: DateRangeValue;
}

export const EMPTY_ORDER_FILTERS: OrdersState = {
  q: "",
  status: "all",
  course: "all",
  date: { preset: "all" },
};

/** My Enrollments view: filters and the open enrollment, as kept in the URL. */
export interface EnrollmentsState {
  q: string;
  status: EnrollmentStatus | "all";
  course: string;
  date: DateRangeValue;
}

export const EMPTY_ENROLLMENT_FILTERS: EnrollmentsState = {
  q: "",
  status: "all",
  course: "all",
  date: { preset: "all" },
};

export const dayDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export const dateTime = (iso: string) =>
  `${dayDate(iso)}, ${new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;

/** Copy to the clipboard with feedback; false when the browser blocks it. */
export async function copyText(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied`, { description: text });
    return true;
  } catch {
    toast.error(`Couldn't copy the ${what.toLowerCase()}`, {
      description: "Select it and press Ctrl+C instead.",
    });
    return false;
  }
}

/** Pages that aren't built yet say so instead of leading nowhere. */
export const soon = (what: string) => () =>
  toast.info(`${what} is coming soon.`, {
    description: "It's the next part of the learner portal.",
  });

/** A course's status is its enrollment's (cancelled enrollments only appear under Enrollments). */
export const ENROLLMENT_STATES: readonly CourseStatus[] = [
  "active",
  "pending",
  "suspended",
  "completed",
];

export const STATUS: Record<CourseStatus, { label: string; tone: "info" | "warning" | "success" }> =
  {
    active: { label: "Active", tone: "info" },
    pending: { label: "Pending", tone: "warning" },
    suspended: { label: "Suspended", tone: "warning" },
    completed: { label: "Completed", tone: "success" },
  };

/** Where a course stands in the external LMS, in a few words (learning progress lives there). */
export const LMS_STATE: Record<
  LmsState,
  { label: string; tone: "info" | "warning" | "success" | "neutral" }
> = {
  ready: { label: "Ready to start", tone: "success" },
  no_url: { label: "Access ready", tone: "success" },
  setting_up: { label: "Setting up access", tone: "warning" },
  unavailable: { label: "Online access not set up", tone: "neutral" },
  locked: { label: "Not open", tone: "neutral" },
};

export function lmsLine(c: { lms: { state: LmsState } }) {
  return LMS_STATE[c.lms.state].label;
}

/** My Courses view: the status tab and filters, as kept in the URL. */
export interface MyCoursesState {
  q: string;
  status: CourseStatus | "all";
  category: string;
  instructor: string;
}

export const EMPTY_COURSE_FILTERS: MyCoursesState = {
  q: "",
  status: "all",
  category: "all",
  instructor: "all",
};

export function ago(iso: string | null, now = Date.now()) {
  if (!iso) return "Not started";
  const mins = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (mins < 60) return `${Math.max(1, mins)} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "Yesterday" : `${d} days ago`;
}

/** "today, 09:40" / "yesterday, 18:05", falling back to relative days. */
export function lastAccessed(iso: string | null) {
  if (!iso) return "never";
  const time = new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const days = Math.round(
    (new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000,
  );
  if (days === 0) return `today, ${time}`;
  if (days === 1) return `yesterday, ${time}`;
  return ago(iso).toLowerCase();
}

export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short" });
