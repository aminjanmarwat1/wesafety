import { Link } from "@tanstack/react-router";
import { Award, BadgeCheck, CalendarDays, Copy, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/common/states";
import { PageContainer, PageHeader } from "@/components/layout/PageContainer";
import { useStudentCertificates } from "@/hooks/useStudentPortal";
import { formatNumber } from "@/lib/format";
import type { StudentCertificate } from "@/api/learner";
import { ToneBadge } from "../../admin/affiliates/AffiliateBits";
import { AdminKpiCard } from "../../admin/dashboard/AdminKpiCard";
import { PageViewTabs } from "../../sales-agent/PageViewTabs";
import { copyText, dayDate } from "../studentMeta";
import { CertificateArt } from "./CertificateArt";
import { CertificateDetailDialog } from "./CertificateDetailDialog";
import { CERTIFICATE_STATUS, type CertificateStatus } from "./certificateMeta";

function CertificateCard({ cert, onView }: { cert: StudentCertificate; onView: () => void }) {
  const st = CERTIFICATE_STATUS[cert.status];
  return (
    <article
      aria-labelledby={`cert-${cert.id}`}
      className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card transition-shadow duration-150 hover:shadow-card"
    >
      <button
        type="button"
        onClick={onView}
        aria-label={`Preview ${cert.course} certificate`}
        className="group block bg-surface p-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/30"
      >
        <CertificateArt
          cert={cert}
          className="transition-transform duration-200 group-hover:-translate-y-0.5"
        />
      </button>
      <div className="flex flex-1 flex-col border-t border-border p-5">
        <div className="flex items-start justify-between gap-3">
          <h2 id={`cert-${cert.id}`} className="text-[15px] font-semibold leading-snug">
            {cert.course}
          </h2>
          <ToneBadge tone={st.tone} label={st.label} />
        </div>
        <dl className="mt-3 space-y-1.5 text-xs">
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Student</dt>
            <dd className="font-medium">{cert.studentName}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Certificate no.</dt>
            <dd className="font-mono font-medium">{cert.code ?? "Awaiting issue"}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Completed</dt>
            <dd className="font-medium">{dayDate(cert.issuedAt)}</dd>
          </div>
        </dl>
        <div className="mt-auto grid grid-cols-2 gap-2 pt-5">
          <Button size="sm" className="h-8" onClick={onView}>
            <Eye className="size-3.5" />
            View
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8"
            disabled={!cert.code}
            onClick={() => cert.code && void copyText(cert.code, "Certificate number")}
            aria-label={`Copy the ${cert.course} certificate number`}
          >
            <Copy className="size-3.5" />
            Copy No.
          </Button>
        </div>
      </div>
    </article>
  );
}

export function CertificatesPage({
  selectedId,
  onSelect,
  status,
  onStatus,
}: {
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  status: CertificateStatus | "all";
  onStatus: (s: CertificateStatus | "all") => void;
}) {
  const q = useStudentCertificates();
  const certs = q.data;
  const unavailable = q.errorCode === "lms_certificates_unavailable";
  const year = new Date().getFullYear();
  const thisYear = (certs ?? []).filter((c) => new Date(c.issuedAt).getFullYear() === year).length;
  const issued = (certs ?? []).filter((c) => c.status === "issued").length;
  const awaiting = (certs ?? []).length - issued;
  const shown = (certs ?? []).filter((c) => status === "all" || c.status === status);

  return (
    <PageContainer>
      <PageHeader
        title="My Certificates"
        description="View and manage your completed course certificates."
      />

      {q.error ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <ErrorState
            title={
              unavailable ? "Certificate status unavailable" : "We couldn't load your certificates"
            }
            description={
              unavailable
                ? "Certificates cannot be verified by the LMS yet. Contact TST support if you need help with a certificate."
                : "Check your connection and try again."
            }
            onRetry={q.refetch}
          />
        </div>
      ) : certs && certs.length === 0 ? (
        <div className="rounded-xl border border-border bg-card py-10">
          <EmptyState
            icon={<Award className="size-5" />}
            title="No certificates yet"
            description="When TST completes one of your courses that carries a certificate, it appears here."
            action={
              <Button asChild>
                <Link to="/student/courses">Go to My Courses</Link>
              </Button>
            }
          />
        </div>
      ) : (
        <div className="space-y-8">
          <section
            aria-label="Certificate summary"
            className="grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-3"
          >
            <AdminKpiCard
              label="Total Certificates"
              value={formatNumber(certs?.length ?? 0)}
              hint="Completed courses with a certificate"
              icon={<Award />}
              loading={q.loading}
              error={q.error}
            />
            <AdminKpiCard
              label="This Year"
              value={formatNumber(thisYear)}
              hint={`Completed in ${year}`}
              icon={<CalendarDays />}
              loading={q.loading}
            />
            <AdminKpiCard
              label="Issued Certificates"
              value={formatNumber(issued)}
              hint={awaiting ? `${awaiting} awaiting issue` : "All issued"}
              icon={<BadgeCheck />}
              loading={q.loading}
            />
          </section>

          <PageViewTabs
            label="Certificate status"
            value={status}
            onChange={onStatus}
            className="-mb-3 max-w-full overflow-x-auto scrollbar-slim"
            tabs={[
              { value: "all", label: "All Certificates", count: certs?.length },
              { value: "issued", label: "Issued", count: certs ? issued : undefined },
              {
                value: "awaiting",
                label: "Awaiting issue",
                count: certs ? awaiting : undefined,
              },
            ]}
          />

          {!certs ? (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3" aria-busy="true">
              {Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} className="h-[420px] rounded-xl" />
              ))}
            </div>
          ) : shown.length === 0 ? (
            <div className="rounded-xl border border-border bg-card py-10">
              <EmptyState
                icon={<BadgeCheck className="size-5" />}
                title={
                  status === "issued" ? "No issued certificates yet" : "Nothing awaiting issue"
                }
                description={
                  status === "issued"
                    ? "TST issues the certificate number after completing your course."
                    : "Every certificate you've earned has its number."
                }
              />
            </div>
          ) : (
            <section
              aria-label="Certificates"
              className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3"
            >
              {shown.map((c) => (
                <CertificateCard key={c.id} cert={c} onView={() => onSelect(c.id)} />
              ))}
            </section>
          )}
        </div>
      )}

      <CertificateDetailDialog
        cert={certs?.find((c) => c.id === selectedId) ?? null}
        onClose={() => onSelect(null)}
      />
    </PageContainer>
  );
}
