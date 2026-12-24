import type { ContactChannel, LeadStatus, SalesLead } from "@/api/sales";
import type { LeadValues } from "./LeadForm";

/** What the drawer is showing: the lead, or one of its action forms. */
export type LeadMode = "view" | "edit" | "contact" | "schedule" | "convert" | "lost";

/** Column dot per pipeline stage — blues for progress, green for won, red for lost. */
export const STAGE_DOT: Record<LeadStatus, string> = {
  new: "bg-primary",
  contacted: "bg-chart-2",
  interested: "bg-chart-3",
  follow_up: "bg-warning",
  qualified: "bg-chart-4",
  converted: "bg-success",
  lost: "bg-destructive",
};

export const STAGE_HINT: Record<LeadStatus, string> = {
  new: "Not called yet",
  contacted: "Reached at least once",
  interested: "Wants the course",
  follow_up: "Call booked",
  qualified: "Ready to enrol",
  converted: "Enrolled",
  lost: "Closed",
};

export const CHANNELS: { value: ContactChannel; label: string }[] = [
  { value: "call", label: "Call" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "email", label: "Email" },
  { value: "meeting", label: "Meeting" },
];

export const isClosed = (l: Pick<SalesLead, "status">) =>
  l.status === "converted" || l.status === "lost";

export const isOverdue = (iso: string | null) =>
  Boolean(iso && new Date(iso).getTime() < Date.now());

/** "0300 1234567" → "tel:+923001234567". */
export const telHref = (phone: string) => {
  const d = phone.replace(/\D/g, "");
  return `tel:+${d.startsWith("92") ? d : `92${d.replace(/^0/, "")}`}`;
};

/** WhatsApp chat link for a Pakistani mobile number. */
export const whatsappHref = (phone: string) => telHref(phone).replace("tel:+", "https://wa.me/");

export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

const pad = (n: number) => String(n).padStart(2, "0");
export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export function valuesFromLead(l: SalesLead): LeadValues {
  return {
    name: l.name,
    email: l.email ?? "",
    phone: l.phone,
    course: l.course,
    source: l.source,
    priority: l.priority,
    expectedValue: String(l.expectedValue),
    notes: l.notes,
    followUpDate: "",
    followUpTime: "",
  };
}
