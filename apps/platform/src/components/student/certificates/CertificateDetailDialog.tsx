import type { ReactNode } from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { StudentCertificate } from "@/api/learner";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { copyText, dayDate } from "../studentMeta";
import { CertificateArt } from "./CertificateArt";
import { CERTIFICATE_STATUS } from "./certificateMeta";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border/60 py-2 text-sm last:border-b-0 sm:block sm:border-b-0 sm:py-0">
      <dt className="shrink-0 text-muted-foreground sm:text-xs">{label}</dt>
      <dd className="min-w-0 text-right font-medium sm:mt-0.5 sm:text-left">{children}</dd>
    </div>
  );
}

/** The certificate as TST recorded it: number, course, completion date and issuer. */
export function CertificateDetailDialog({
  cert,
  onClose,
}: {
  cert: StudentCertificate | null;
  onClose: () => void;
}) {
  const st = cert ? CERTIFICATE_STATUS[cert.status] : null;
  return (
    <Dialog open={cert !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl">
        {cert && st ? (
          <>
            <DialogHeader>
              <DialogTitle>Certificate of Completion</DialogTitle>
              <DialogDescription>
                {cert.course} ·{" "}
                <span className="font-mono">{cert.code ?? "number awaiting issue"}</span>
              </DialogDescription>
            </DialogHeader>

            <div className="rounded-lg bg-surface p-2 sm:p-4">
              <CertificateArt cert={cert} />
            </div>

            <dl className="grid gap-x-6 sm:grid-cols-3 sm:gap-y-4">
              <Row label="Student name">{cert.studentName}</Row>
              <Row label="Student ID">
                <span className="font-mono text-xs">{cert.studentId}</span>
              </Row>
              <Row label="Course">{cert.course}</Row>
              <Row label="Completion date">{dayDate(cert.issuedAt)}</Row>
              <Row label="Certificate number">
                {cert.code ? (
                  <span className="font-mono text-xs">{cert.code}</span>
                ) : (
                  <span className="font-normal text-muted-foreground">Awaiting issue by TST</span>
                )}
              </Row>
              <Row label="Status">
                <ToneBadge tone={st.tone} label={st.label} />
              </Row>
              <Row label="Issuer">{cert.issuer}</Row>
              <Row label="Enrollment">
                <span className="font-mono text-xs">{cert.enrollmentId}</span>
              </Row>
            </dl>

            <DialogFooter className="gap-2 sm:gap-2">
              {cert.code ? (
                <Button
                  variant="outline"
                  onClick={() => void copyText(cert.code!, "Certificate number")}
                >
                  <Copy className="size-4" />
                  Copy Certificate Number
                </Button>
              ) : null}
              <Button onClick={onClose}>Close</Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
