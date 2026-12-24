/**
 * Help & Support (/api/help, /api/support/*). Every signed-in portal gets its Help settings
 * (request categories, priorities — no promised response times — attachment rules, the support
 * contact channels that are actually configured, and the real figures the help text quotes).
 * Learners, affiliates, sales agents and Admins send support requests and see only their own;
 * staff with support.view work the inbox. Ownership always comes from the session.
 */
import { download, http } from "./client";

export type HelpPortal = "student" | "affiliate" | "sales_agent" | "admin" | "super_admin";
export type SupportStatus = "open" | "in_progress" | "waiting" | "resolved";
export type SupportPriority = "low" | "normal" | "high" | "urgent";

export interface HelpMeta {
  portal: HelpPortal;
  /** Super Admins answer requests; they don't send them. */
  canSubmit: boolean;
  /** Only the channels configured on the server; null when none are. */
  contact: { email?: string; phone?: string; whatsapp?: string; hours?: string } | null;
  categories: { value: string; label: string }[];
  priorities: { value: SupportPriority; label: string; description: string }[];
  attachments: { maxFiles: number; maxBytes: number; extensions: string[] };
  /** Real programme figures for the help text (which ones depends on the portal). */
  facts: HelpFacts;
}

export interface HelpFacts {
  minPayout?: number;
  maxPayout?: number;
  validationDays?: number;
  attributionDays?: number;
  defaultRate?: number;
  /** The signed-in partner's own rate (null = course / rule rates apply). */
  ownRate?: number | null;
  refundWindowDays?: number;
  monthlyTarget?: number | null;
  refundLimit?: number;
  maxCommissionRate?: number;
  maxFixedCommission?: number;
  maxAgentRate?: number;
  loyaltyAdjustLimit?: number;
  loyaltyRewardLimit?: number;
  loyaltyExpiryMonths?: number;
  pointValuePkr?: number;
  salesValidationDays?: number;
}

export interface SupportAttachment {
  /** ATT-000123 */
  id: string;
  name: string;
  size: number;
  type: string;
}

export interface SupportMessage {
  id: number;
  kind: "message" | "note" | "status";
  side: "requester" | "staff";
  /** Internal staff note — only ever present in the staff inbox. */
  internal: boolean;
  /** "You", "TST Support" (requester view) or the staff member's name (inbox). */
  author: string;
  mine: boolean;
  body: string | null;
  from: SupportStatus | null;
  to: SupportStatus | null;
  statusText: string | null;
  attachments: SupportAttachment[];
  at: string;
}

export interface SupportRequestSummary {
  /** SUP-000123 */
  id: string;
  subject: string;
  category: string;
  categoryLabel: string;
  priority: SupportPriority;
  priorityLabel: string;
  status: SupportStatus;
  statusLabel: string;
  messages: number;
  attachments: number;
  /** Latest public reply from TST Support (excerpt). */
  lastReply: string | null;
  lastReplyAt: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  /** Inbox only. */
  requester?: { name: string; portal: string; portalLabel: string };
  lastRequesterAt?: string | null;
}

export interface SupportRequestDetail {
  request: SupportRequestSummary;
  thread: SupportMessage[];
  canReply: boolean;
  canResolve: boolean;
}

export interface SupportRequestPage {
  items: SupportRequestSummary[];
  pagination: { page: number; perPage: number; total: number; totalPages: number };
  counts: { total: number; active: number; waiting: number };
}

export interface SupportRequestInput {
  subject: string;
  category: string;
  priority: SupportPriority;
  message: string;
}

export type InboxStatusFilter = SupportStatus | "active" | "all";

export interface InboxParams {
  status?: InboxStatusFilter | undefined;
  portal?: "student" | "affiliate" | "sales_agent" | "admin" | undefined;
  search?: string | undefined;
  page?: number | undefined;
  per_page?: number | undefined;
}

export interface InboxPage {
  items: SupportRequestSummary[];
  pagination: SupportRequestPage["pagination"];
  counts: Record<"total" | "active" | SupportStatus, number>;
  canReply: boolean;
}

export interface InboxDetail {
  request: SupportRequestSummary;
  requester: {
    name: string;
    email: string;
    portal: string;
    portalLabel: string;
    reference: { type: "student" | "affiliate"; id: string } | null;
  };
  thread: SupportMessage[];
  canReply: boolean;
  statuses: { value: SupportStatus; label: string }[];
}

const enc = encodeURIComponent;
const query = (params: object) => {
  const q: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q[k] = String(v);
  return q;
};

export const helpApi = {
  meta: () => http.get<HelpMeta>("/api/help"),

  // The signed-in user's own requests.
  mine: (status: "active" | SupportStatus | "" = "", page = 1) =>
    http.get<SupportRequestPage>("/api/support/requests", query({ status, page, per_page: 50 })),
  get: (id: string) => http.get<SupportRequestDetail>(`/api/support/requests/${enc(id)}`),
  create: (input: SupportRequestInput) =>
    http.post<SupportRequestDetail>("/api/support/requests", input),
  followUp: (id: string, message: string) =>
    http.post<SupportRequestDetail>(`/api/support/requests/${enc(id)}/messages`, { message }),
  resolve: (id: string) =>
    http.post<SupportRequestDetail>(`/api/support/requests/${enc(id)}/resolve`),
  /** Adds a file to your own message (right after sending it). */
  attach: (messageId: number, file: File) =>
    http.upload<SupportAttachment>(`/api/support/messages/${messageId}/attachments`, file),
  download: (attachmentId: string) => download(`/api/support/attachments/${enc(attachmentId)}`),

  // Staff inbox (support.view; replies, notes and status need support.edit).
  inbox: (params: InboxParams = {}) => http.get<InboxPage>("/api/support/inbox", query(params)),
  inboxGet: (id: string) => http.get<InboxDetail>(`/api/support/inbox/${enc(id)}`),
  reply: (id: string, message: string, status?: SupportStatus) =>
    http.post<InboxDetail>(`/api/support/inbox/${enc(id)}/reply`, {
      message,
      ...(status ? { status } : {}),
    }),
  note: (id: string, note: string) =>
    http.post<InboxDetail>(`/api/support/inbox/${enc(id)}/notes`, { note }),
  setStatus: (id: string, status: SupportStatus) =>
    http.post<InboxDetail>(`/api/support/inbox/${enc(id)}/status`, { status }),
};

/** Why a file can't be attached under the server's rules, or null. */
export function attachmentProblem(
  file: { name: string; size: number },
  rules: HelpMeta["attachments"],
) {
  const dot = file.name.lastIndexOf(".");
  const ext = dot < 0 ? "" : file.name.slice(dot + 1).toLowerCase();
  if (!rules.extensions.includes(ext))
    return "Attach an image (PNG, JPG, WebP), PDF, text, CSV, Word or Excel file.";
  if (file.size > rules.maxBytes)
    return `Files can be up to ${Math.round((rules.maxBytes / 1048576) * 10) / 10} MB.`;
  if (file.size === 0) return "That file is empty.";
  return null;
}
