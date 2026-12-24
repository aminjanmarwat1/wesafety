import { ApiError } from "@/api/client";
import type {
  CourseLink,
  CourseRequest,
  EnquiryGroup,
  EnquirySort,
  EnquiryStatus,
  SortDir,
} from "@/api/enquiries";

export const STATUS_META: Record<
  EnquiryStatus,
  { label: string; tone: "warning" | "info" | "neutral" | "danger"; hint: string }
> = {
  new: { label: "Unassigned", tone: "warning", hint: "Waiting for a sales agent" },
  assigned: { label: "Assigned", tone: "info", hint: "A CRM lead with a sales agent" },
  closed: { label: "Closed", tone: "neutral", hint: "No follow-up needed" },
  spam: { label: "Spam", tone: "danger", hint: "Not a genuine enquiry" },
};

export const GROUP_LABEL: Record<EnquiryGroup, string> = {
  active: "Active",
  closed: "Closed",
  all: "All",
};

export const SORT_LABEL: Record<EnquirySort, string> = {
  created: "Submission date",
  name: "Contact name",
  status: "Status",
  market: "Market",
  type: "Enquiry type",
};

/** Natural first direction for each column (newest first for dates, A–Z otherwise). */
export const DEFAULT_DIR: Record<EnquirySort, SortDir> = {
  created: "desc",
  name: "asc",
  status: "asc",
  market: "asc",
  type: "asc",
};

export const PAGE_SIZES = [10, 25, 50] as const;
export const DEFAULT_PAGE_SIZE = 25;

/** The inbox view as kept in the page URL. Search text is deliberately NOT in the URL (it may be an email or phone). */
export interface EnquiryViewState {
  group: EnquiryGroup;
  status: EnquiryStatus | "all";
  market: string;
  type: string;
  /** Stage 1.3.12 */
  request: CourseRequest | "all";
  course: "all" | "unlinked";
  sort: EnquirySort;
  dir: SortDir;
  page: number;
  size: number;
}

/** Stage 1.3.12: what a course enquiry asks for (labels as the API's courseRequests). */
export const REQUEST_META: Record<
  CourseRequest,
  { label: string; short: string; tone: "info" | "success" | "warning" }
> = {
  interest: { label: "Course interest", short: "Interest", tone: "info" },
  registration: {
    label: "Registration at a published fee",
    short: "Registration",
    tone: "success",
  },
  quotation: { label: "Quotation request", short: "Quotation", tone: "warning" },
};

/** Stage 1.3.12: the enquiry's course and the platform catalogue. */
export const LINK_META: Record<
  CourseLink,
  { label: string; tone: "success" | "warning" | "neutral" | "danger"; hint: string }
> = {
  linked: {
    label: "Linked",
    tone: "success",
    hint: "The CRM lead gets this platform course",
  },
  inactive: {
    label: "Linked course inactive",
    tone: "warning",
    hint: "The linked platform course is not active: the lead gets no course",
  },
  not_linked: {
    label: "Not linked",
    tone: "neutral",
    hint: "No platform course yet: the lead gets no course and keeps the website course name",
  },
  unrecognised: {
    label: "Not in catalogue",
    tone: "danger",
    hint: "Not a website catalogue course: the typed name is kept and TST prepares a quotation",
  },
};

/** "USD 1,250.00" / "VND 12,500,000" — a fee exactly as published (never converted). */
export function money(amount: string, currency: string) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return `${currency} ${amount}`;
  return `${currency} ${n.toLocaleString("en-US", {
    minimumFractionDigits: currency === "VND" || currency === "PKR" ? 0 : 2,
    maximumFractionDigits: currency === "VND" || currency === "PKR" ? 0 : 2,
  })}`;
}

export const CONTACT_LABEL: Record<string, string> = {
  email: "Email",
  phone: "Phone call",
  whatsapp: "WhatsApp",
  zalo: "Zalo",
};

export const LANGUAGE_LABEL: Record<string, string> = { vi: "Vietnamese", en: "English" };

/** CRM lead statuses (SalesService::STATUS_LABELS). */
export const LEAD_STATUS_LABEL: Record<string, string> = {
  new: "New",
  contacted: "Contacted",
  interested: "Interested",
  follow_up: "Follow-up",
  qualified: "Qualified",
  converted: "Converted",
  lost: "Lost",
};

/** "20 Dec 2026" in the viewer's own time zone. */
export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** "20 Dec 2026, 14:05 GMT+5": the time zone is spelled out because enquiries come from several countries. */
export const dateTime = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZoneName: "short",
      })
    : "—";

export function relative(iso: string | null) {
  if (!iso) return "—";
  const mins = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return "Yesterday";
  if (d < 30) return `${d} days ago`;
  return shortDate(iso);
}

/** The API refused for a missing permission or application access (403): show the access-denied state. */
export const isDenied = (e: unknown) => e instanceof ApiError && e.status === 403;
