/**
 * Super Admin → Enquiries (Stage 1.3.9), backed by the Core PHP API (/api/enquiries*, Stage 1.3.8).
 * Every call is Super Admin only on the server (auth:super_admin + enquiries.* permissions that no other
 * role can hold); nothing here decides access. Writes send the CSRF token (see client.ts).
 */

import { http } from "./client";

export type EnquiryStatus = "new" | "assigned" | "closed" | "spam";
/** Active = new + assigned; Closed = closed + spam. */
export type EnquiryGroup = "active" | "closed" | "all";
export type EnquirySort = "created" | "name" | "status" | "market" | "type";
export type SortDir = "asc" | "desc";

export const ENQUIRY_STATUSES: EnquiryStatus[] = ["new", "assigned", "closed", "spam"];
export const GROUP_STATUSES: Record<Exclude<EnquiryGroup, "all">, EnquiryStatus[]> = {
  active: ["new", "assigned"],
  closed: ["closed", "spam"],
};

/** Stage 1.3.12: what a course enquiry asks for. */
export type CourseRequest = "interest" | "registration" | "quotation";
export const COURSE_REQUESTS: CourseRequest[] = ["interest", "registration", "quotation"];
/**
 * Stage 1.3.12: how the enquiry's course relates to the platform catalogue — not in the website catalogue
 * (unrecognised), recognised but not linked to a platform course, linked to an active course, or linked to a
 * course that is not active (the lead then gets no course).
 */
export type CourseLink = "unrecognised" | "not_linked" | "linked" | "inactive";

export interface PlatformCourseRef {
  id: number;
  code: string;
  title: string;
  status: string;
}

export interface PublishedFee {
  /** Decimal string as published on the website (never converted or estimated). */
  amount: string;
  currency: string;
  format: string;
}

/** Stage 1.3.12: the website course an enquiry names (enquiry details). */
export interface EnquiryCourse {
  recognised: boolean;
  ref: string | null;
  title: string | null;
  titleVi: string | null;
  /** The course name exactly as the form sent it. */
  asWritten: string | null;
  catalogue: "training" | "global" | null;
  provider: string | null;
  code: string | null;
  registration: "dialog" | "nebosh_page" | "none" | null;
  registrationLabel: string | null;
  request: CourseRequest | null;
  requestLabel: string | null;
  format: string | null;
  currency: string;
  /** The fee the website publishes for this course, format and currency; null = none (quotation). */
  publishedFee: PublishedFee | null;
  /** Every fee the website publishes for the course (any format / currency). */
  publishedFees: { format: string; currency: string; amount: string }[];
  feeNote: string;
  platformCourse: PlatformCourseRef | null;
  link: CourseLink;
}

export interface EnquiryAgentRef {
  name: string | null;
  code: string | null;
}

export interface EnquiryLeadRef {
  /** CRM lead reference, e.g. LD-00012. */
  number: string;
  status: string | null;
}

export interface Enquiry {
  /** Public id (UUID). */
  id: string;
  /** e.g. ENQ-00012 */
  number: string;
  type: string;
  typeLabel: string;
  market: string;
  marketLabel: string;
  currency: string;
  language: string;
  /** Null once anonymised under the retention policy. */
  name: string | null;
  email: string | null;
  phone: string | null;
  organisation: string | null;
  country: string | null;
  courseInterest: string | null;
  preferredContact: string | null;
  messagePreview: string | null;
  consent: { given: boolean; at: string | null; version: string | null };
  marketingConsent: { given: boolean; at: string | null };
  status: EnquiryStatus;
  statusReason: string | null;
  duplicateCount: number;
  lastDuplicateAt: string | null;
  assignedAgent: EnquiryAgentRef | null;
  assignedBy: string | null;
  assignedAt: string | null;
  lead: EnquiryLeadRef | null;
  anonymised: boolean;
  createdAt: string;
  /** Stage 1.3.12 (absent from older API versions): the recognised website course, its title and link. */
  courseRef?: string | null;
  courseTitle?: string | null;
  courseRequest?: CourseRequest | null;
  courseRequestLabel?: string | null;
  courseLink?: CourseLink | null;
}

export interface EnquiryHistoryEvent {
  kind:
    | "submitted"
    | "resubmitted"
    | "assigned"
    | "linked"
    | "closed"
    | "spam"
    | "reopened"
    | "anonymised";
  title: string;
  detail: string | null;
  actor: string | null;
  at: string | null;
}

/** Stage 1.3.11: one person told about one event of the enquiry, in the platform and by email. */
export interface EnquiryNotificationStatus {
  event: "received" | "assigned" | "closed" | "reopened" | "other";
  recipient: { name: string | null; role: string | null };
  inApp: { status: "delivered" | "read" | "none"; at: string | null; readAt: string | null };
  email: {
    status:
      | "none"
      | "queued"
      | "sending"
      | "retrying"
      | "sent"
      | "failed"
      | "skipped"
      | "scheduled"
      | "digest";
    attempts?: number;
    maxAttempts?: number;
    queuedAt: string | null;
    nextAttemptAt?: string | null;
    sentAt?: string | null;
    reason?: string | null;
  };
  at: string | null;
}

export interface MatchingLead {
  number: string;
  status: string;
  agent: { name: string | null; code: string | null } | null;
  createdAt: string;
}

export interface EnquiryDetail extends Enquiry {
  message: string | null;
  details: Record<string, string | number | boolean | null> | null;
  sourcePage: string | null;
  handledAt: string | null;
  anonymisedAt: string | null;
  /** The same contact's other enquiries (by email or phone). */
  related: { id: string; number: string; type: string; status: EnquiryStatus; createdAt: string }[];
  /** The contact's open CRM leads (any agent): assignment links to one instead of creating another. */
  matchingLeads: MatchingLead[];
  history: EnquiryHistoryEvent[];
  /** Stage 1.3.11: who was notified and what happened to each email (absent from older API versions). */
  notifications?: EnquiryNotificationStatus[];
  /** Stage 1.3.12: the course the enquiry names (null when it names none). */
  course?: EnquiryCourse | null;
  /** Stage 1.3.12: the platform course code of the CRM lead, once assigned. */
  leadCourse?: string | null;
}

export interface EnquiryPage {
  items: Enquiry[];
  pagination: { page: number; perPage: number; total: number; totalPages: number };
  counts: Record<EnquiryStatus, number>;
  types: Record<string, string>;
  /** Stage 1.3.12: course request labels. */
  courseRequests?: Record<CourseRequest, string>;
  markets: Record<string, { label: string; currencies: string[] }>;
  sort: { key: EnquirySort; dir: SortDir };
  /** Whether the public intake is switched on and fully configured (booleans only). */
  intake: { enabled: boolean; configured: boolean };
}

export interface EnquiryListQuery {
  group: EnquiryGroup;
  status: EnquiryStatus | "all";
  market: string;
  type: string;
  /** Stage 1.3.12: course request filter ("all" = any). */
  request: CourseRequest | "all";
  /** Stage 1.3.12: "unlinked" = course enquiries whose course has no active platform course. */
  course: "all" | "unlinked";
  q: string;
  sort: EnquirySort;
  dir: SortDir;
  page: number;
  size: number;
}

export interface EligibleAgent {
  code: string;
  name: string;
  region: string | null;
  onLeave: boolean;
  openLeads: number;
}

export type AssignTarget = { agent: string } | { lead: string };

/** Stage 1.3.12: one website course and its link to a platform course. */
export interface WebsiteCourseMapping {
  ref: string;
  title: string;
  titleVi: string | null;
  catalogue: "training" | "global" | string;
  provider: string | null;
  code: string | null;
  registration: "dialog" | "nebosh_page" | "none" | null;
  formats: string[];
  publishedFees: { format: string; currency: string; amount: string }[];
  platformCourse: PlatformCourseRef | null;
  link: Exclude<CourseLink, "unrecognised">;
  mappedBy: string | null;
  mappedAt: string | null;
  enquiries: { total: number; open: number };
}

export interface WebsiteCourseMappingIndex {
  items: WebsiteCourseMapping[];
  /** Platform courses that can be linked (not archived). */
  platformCourses: PlatformCourseRef[];
  summary: {
    websiteCourses: number;
    linked: number;
    inactive: number;
    notLinked: number;
    platformCourses: number;
    unrecognisedEnquiries: number;
  };
  catalogueVersion: number;
}

export const enquiriesApi = {
  list: (q: EnquiryListQuery) =>
    http.get<EnquiryPage>("/api/enquiries", {
      group: q.group,
      status: q.status === "all" ? undefined : q.status,
      market: q.market === "all" ? undefined : q.market,
      type: q.type === "all" ? undefined : q.type,
      request: q.request === "all" ? undefined : q.request,
      course: q.course === "all" ? undefined : q.course,
      q: q.q.trim() || undefined,
      sort: q.sort,
      dir: q.dir,
      page: q.page,
      per_page: q.size,
    }),
  show: (id: string) => http.get<EnquiryDetail>(`/api/enquiries/${encodeURIComponent(id)}`),
  agents: () => http.get<{ items: EligibleAgent[] }>("/api/enquiries/agents"),
  assign: (id: string, target: AssignTarget) =>
    http.post<Enquiry & { linkedExistingLead: boolean }>(
      `/api/enquiries/${encodeURIComponent(id)}/assign`,
      target,
    ),
  setStatus: (id: string, status: "closed" | "spam" | "new", reason: string) =>
    http.post<Enquiry>(`/api/enquiries/${encodeURIComponent(id)}/status`, {
      status,
      ...(reason.trim() ? { reason: reason.trim() } : {}),
    }),
  /** Stage 1.3.12: website courses and their platform course links. */
  courses: () => http.get<WebsiteCourseMappingIndex>("/api/enquiries/courses"),
  /** Stage 1.3.12: link a website course to an existing platform course (null = unlink). */
  mapCourse: (ref: string, courseId: number | null) =>
    http.put<{ ref: string; platformCourse: PlatformCourseRef | null; link: string }>(
      "/api/enquiries/courses",
      { ref, courseId },
    ),
};
