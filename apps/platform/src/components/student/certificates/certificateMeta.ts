import type { StudentCertificate } from "@/api/learner";

export type CertificateStatus = StudentCertificate["status"];

/** Issued = TST recorded a certificate number; awaiting = the course is completed, the number isn't issued yet. */
export const CERTIFICATE_STATUS: Record<
  CertificateStatus,
  { label: string; tone: "success" | "warning" }
> = {
  issued: { label: "Issued", tone: "success" },
  awaiting: { label: "Awaiting issue", tone: "warning" },
};
