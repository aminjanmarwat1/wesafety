import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Award } from "lucide-react";
import { BrandMark } from "@/components/layout/Sidebar";
import { cn } from "@/lib/utils";
import type { StudentCertificate } from "@/api/learner";

/** Drawn at a fixed A4-landscape size, then scaled to fit, so thumbnails are exact miniatures. */
const W = 800;
const H = 566;

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

function Corner({ className }: { className: string }) {
  return <span className={cn("absolute size-7 border-[#1d4ed8]", className)} aria-hidden="true" />;
}

export function CertificateArt({
  cert,
  className,
}: {
  cert: StudentCertificate;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setScale(el.getBoundingClientRect().width / W);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const external = cert.awardingBody !== "TST Partner";
  const number = cert.code ?? "Number awaiting issue";
  const facts = [
    cert.modules ? `${cert.modules} modules` : null,
    cert.hours ? `${cert.hours} hours` : null,
    external ? `Awarded by ${cert.awardingBody}` : null,
  ].filter(Boolean);
  return (
    <div
      ref={ref}
      role="img"
      aria-label={`Certificate of completion for ${cert.course}, awarded to ${cert.studentName}, ${number}`}
      className={cn("relative w-full overflow-hidden rounded-md bg-white shadow-card", className)}
      style={{ aspectRatio: `${W} / ${H}` }}
    >
      <div
        aria-hidden="true"
        className={cn(
          "app-nav absolute left-0 top-0 origin-top-left bg-white text-center text-slate-900",
          scale === 0 && "invisible",
        )}
        style={{ width: W, height: H, transform: `scale(${scale})` }}
      >
        {/* Frame */}
        <div className="absolute inset-[18px] rounded-sm border-2 border-[#1d4ed8]/25" />
        <div className="absolute inset-[26px] rounded-sm border border-[#1d4ed8]/15" />
        <Corner className="left-[18px] top-[18px] border-l-[3px] border-t-[3px]" />
        <Corner className="right-[18px] top-[18px] border-r-[3px] border-t-[3px]" />
        <Corner className="bottom-[18px] left-[18px] border-b-[3px] border-l-[3px]" />
        <Corner className="bottom-[18px] right-[18px] border-b-[3px] border-r-[3px]" />
        <div className="absolute inset-[26px] opacity-[0.035] [background-image:radial-gradient(circle_at_1px_1px,#1d4ed8_1px,transparent_0)] [background-size:16px_16px]" />

        <div className="relative flex h-full flex-col items-center px-20 pt-14">
          <BrandMark />
          <p className="mt-7 text-[13px] font-semibold uppercase tracking-[0.32em] text-[#1d4ed8]">
            Certificate of Completion
          </p>
          <p className="mt-5 text-[13px] text-slate-500">This is to certify that</p>
          <p className="mt-2 font-serif text-[42px] font-semibold leading-tight tracking-[-0.01em]">
            {cert.studentName}
          </p>
          <span className="mt-2 h-px w-80 bg-slate-200" />
          <p className="mt-4 text-[13px] text-slate-500">has successfully completed the course</p>
          <p className="mt-1.5 max-w-[600px] text-[24px] font-semibold leading-snug tracking-[-0.01em]">
            {cert.course}
          </p>
          {facts.length ? (
            <p className="mt-2 text-[12px] text-slate-500">{facts.join(" · ")}</p>
          ) : null}

          <div className="mt-auto grid w-full grid-cols-3 items-end gap-8 pb-14 text-[11px] text-slate-500">
            <div>
              <p className="text-[15px] font-semibold leading-none text-slate-800">{cert.issuer}</p>
              <p className="mt-2 border-t border-slate-300 pt-1.5">Issued by</p>
            </div>
            <div className="flex justify-center">
              <span className="relative grid size-[88px] place-items-center rounded-full bg-gradient-to-br from-[#2563eb] to-[#1e3a8a] text-white shadow-md">
                <span className="absolute inset-[5px] rounded-full border border-white/40" />
                <span className="flex flex-col items-center">
                  <Award className="size-7" />
                  <span className="mt-1 text-[8px] font-semibold uppercase tracking-[0.18em]">
                    {cert.status === "issued" ? "Issued" : "Pending"}
                  </span>
                </span>
              </span>
            </div>
            <div>
              <p className="text-[13px] font-semibold text-slate-800">{longDate(cert.issuedAt)}</p>
              <p className="mt-2 border-t border-slate-300 pt-1.5">
                Date of completion · <span className="font-mono">{number}</span>
              </p>
            </div>
          </div>
          <p className="absolute bottom-9 left-0 right-0 text-[10px] tracking-wide text-slate-400">
            {cert.studentId}
          </p>
        </div>
      </div>
    </div>
  );
}
