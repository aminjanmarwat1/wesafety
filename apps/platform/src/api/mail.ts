/**
 * Super Admin → Settings → Mail (Core PHP API, App\Services\Mail). The SMTP password is write-only:
 * the API only says whether one is stored (`passwordSet`, masked) — send an empty `password` to keep
 * it. "Accepted" by the mail server never means "delivered to the inbox".
 */
import { http } from "./client";

export type MailEncryption = "starttls" | "ssl" | "none";
export type MailNotificationMode = "preferences" | "security_only";
export type MailStatus = "not_configured" | "disabled" | "enabled";

export interface MailSettings {
  enabled: boolean;
  transport: "smtp";
  host: string;
  port: number | null;
  encryption: MailEncryption;
  auth: boolean;
  username: string;
  passwordSet: boolean;
  passwordMasked: string | null;
  /** false: a password is stored but the server key can't open it (re-enter it). */
  passwordReadable: boolean | null;
  fromEmail: string;
  fromName: string;
  replyTo: string;
  notificationMode: MailNotificationMode;
  configured: boolean;
  status: MailStatus;
  /** The server has a MAIL_ENCRYPTION_KEY (needed to store a password). */
  keyReady: boolean;
  /** Where links in emails point (server configuration). */
  frontendUrl: string;
  lastTest: { at: string; ok: boolean; message: string | null } | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  /** Null means the statistics query failed; successful empty results contain genuine zeros. */
  outbox: { pending: number; failed: number; sent24h: number; review: number } | null;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface MailSettingsInput {
  host: string;
  port: number;
  encryption: MailEncryption;
  auth: boolean;
  username: string;
  /** Empty keeps the stored password. */
  password: string;
  fromEmail: string;
  fromName: string;
  replyTo: string;
  notificationMode: MailNotificationMode;
  enabled: boolean;
}

export interface MailTestResult {
  ok: boolean;
  category: string | null;
  message: string;
  settings: MailSettings;
}

export type MailDeliveryStatus = "pending" | "sending" | "sent" | "failed" | "skipped";
export type MailDeliveryFilter = MailDeliveryStatus | "all" | "review";

export interface MailDelivery {
  id: string;
  /** Available only when a result containing the SMTP identifier was persisted. */
  messageId: string | null;
  template: string;
  category: "security" | "account" | "notification" | "test";
  subject: string;
  /** Masked, e.g. "st•••@example.com". */
  recipient: string;
  recipientName: string | null;
  status: MailDeliveryStatus;
  attempts: number;
  maxAttempts: number;
  errorCategory: string | null;
  error: string | null;
  nextAttemptAt: string | null;
  /** When the mail server accepted it (not proof of inbox delivery). */
  sentAt: string | null;
  createdAt: string;
  canRetry: boolean;
}

export interface MailDeliveryPage {
  items: MailDelivery[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export const mailApi = {
  get: () => http.get<MailSettings>("/api/settings/mail"),
  save: (input: MailSettingsInput) => http.put<MailSettings>("/api/settings/mail", input),
  testConnection: () => http.post<MailTestResult>("/api/settings/mail/test-connection", {}),
  sendTest: (to: string) => http.post<MailTestResult>("/api/settings/mail/test-email", { to }),
  deliveries: (params: { status?: MailDeliveryFilter; page?: number }) => {
    const q = new URLSearchParams();
    if (params.status && params.status !== "all") q.set("status", params.status);
    if (params.page && params.page > 1) q.set("page", String(params.page));
    const s = q.toString();
    return http.get<MailDeliveryPage>(`/api/settings/mail/deliveries${s ? `?${s}` : ""}`);
  },
  retry: (id: string) =>
    http.post<{ retried: boolean }>(`/api/settings/mail/deliveries/${id}/retry`, {}),
};
