import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { CertificatesPage } from "@/components/student/certificates/CertificatesPage";
import type { RawSearch } from "@/lib/adminSearch";
import type { StudentCertificate } from "@/api/learner";

type CertificateStatus = StudentCertificate["status"];

interface CertificatesSearch {
  /** Page tab: All Certificates (default), Issued or Awaiting issue. */
  status?: CertificateStatus | undefined;
  /** Certificate open in the preview. */
  certificate?: string | undefined;
}

export const Route = createFileRoute("/student/_shell/certificates")({
  head: () => ({
    meta: [
      { title: "My Certificates — TST Learner Portal" },
      { name: "description", content: "View and manage your completed course certificates." },
    ],
  }),
  validateSearch: (search: RawSearch): CertificatesSearch => {
    const c = search["certificate"];
    const s = search["status"];
    return {
      status: s === "issued" || s === "awaiting" ? s : undefined,
      certificate: typeof c === "string" && /^[A-Z0-9][A-Z0-9-]{2,29}$/i.test(c) ? c : undefined,
    };
  },
  component: CertificatesRoute,
});

function CertificatesRoute() {
  const { certificate, status } = Route.useSearch();
  const navigate = Route.useNavigate();
  const onSelect = useCallback(
    (id: string | null) =>
      void navigate({
        search: (prev) => ({ ...prev, certificate: id ?? undefined }),
        replace: true,
      }),
    [navigate],
  );
  const onStatus = useCallback(
    (s: CertificateStatus | "all") =>
      void navigate({
        search: (prev) => ({ ...prev, status: s === "all" ? undefined : s }),
        replace: true,
      }),
    [navigate],
  );
  return (
    <CertificatesPage
      selectedId={certificate ?? null}
      onSelect={onSelect}
      status={status ?? "all"}
      onStatus={onStatus}
    />
  );
}
