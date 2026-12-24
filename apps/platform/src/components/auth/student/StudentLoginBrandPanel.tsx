import { BookOpen, GraduationCap, LineChart } from "lucide-react";
import { BrandMark } from "@/components/layout/Sidebar";

const HIGHLIGHTS = [
  { icon: BookOpen, text: "Your courses and batch schedule" },
  { icon: LineChart, text: "Progress on every module" },
  { icon: GraduationCap, text: "Enrollments and certificates" },
];

/** Soft blue shapes behind the panel — decoration only. */
function AbstractShapes() {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
      <div className="absolute -right-24 -top-24 size-80 rounded-full bg-primary/10 blur-3xl" />
      <div className="absolute -bottom-32 -left-20 size-96 rounded-full bg-chart-2/15 blur-3xl" />
      <div className="absolute right-12 top-1/3 size-40 rounded-full border border-primary/10" />
      <div className="absolute right-24 top-[38%] size-20 rounded-full border border-primary/15" />
      <div className="absolute inset-0 text-primary opacity-[0.07] [background-image:radial-gradient(circle_at_1px_1px,currentColor_1px,transparent_0)] [background-size:22px_22px]" />
    </div>
  );
}

/**
 * Brand side of the learner sign-in: TST Partner · Education Platform, the headline and
 * a light abstract backdrop. Full panel from tablet up; a compact header on phones.
 */
export function StudentLoginBrandPanel() {
  return (
    <>
      {/* Tablet and desktop */}
      <div className="app-nav relative hidden flex-col justify-between overflow-hidden border-r border-border bg-primary-soft/60 p-10 md:flex md:w-[46%] lg:w-auto lg:flex-1 lg:p-12">
        <AbstractShapes />

        <div className="relative">
          <BrandMark />
        </div>

        <div className="relative max-w-md">
          <span className="inline-flex items-center rounded-full border border-primary/15 bg-card px-3 py-1 text-xs font-medium text-primary">
            Learner Portal
          </span>
          <h2 className="mt-4 text-3xl font-semibold leading-tight tracking-[-0.02em] text-foreground lg:text-[2.125rem]">
            Continue your learning journey.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            Access your courses, track your progress and manage your learning experience.
          </p>

          <ul className="mt-8 space-y-3.5 text-sm text-muted-foreground">
            {HIGHLIGHTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-card text-primary">
                  <Icon className="size-4" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>

        {/* Illustrative progress card — not live data. */}
        <div
          className="relative hidden rounded-xl border border-border bg-card p-5 lg:block"
          aria-hidden="true"
        >
          <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
            Your progress
          </p>
          <div className="mt-3 space-y-3">
            {[
              { w: "w-4/5", pct: "80%" },
              { w: "w-2/5", pct: "40%" },
            ].map((c, i) => (
              <div key={i} className="flex items-center gap-3">
                <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
                  <BookOpen className="size-3.5" />
                </span>
                <div className="h-1.5 flex-1 rounded-full bg-primary-light">
                  <div className={`h-full rounded-full bg-primary ${c.w}`} />
                </div>
                <span className="w-8 text-right text-xs font-medium text-primary">{c.pct}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Phones: a compact brand header above the form */}
      <div className="relative overflow-hidden border-b border-border bg-primary-soft/60 px-4 pb-6 pt-8 text-center md:hidden">
        <div
          className="pointer-events-none absolute -right-16 -top-16 size-48 rounded-full bg-primary/10 blur-3xl"
          aria-hidden="true"
        />
        <div className="relative flex items-center justify-center gap-2.5">
          <div className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-lg bg-[#013565]">
            <img src="/logo.png" alt="TST Education" className="size-full object-contain" />
          </div>
          <span className="text-left">
            <span className="block text-sm font-semibold text-foreground">TST Partner</span>
            <span className="block text-xs text-muted-foreground">Education Platform</span>
          </span>
        </div>
        <p className="relative mt-4 text-base font-semibold tracking-[-0.01em] text-foreground">
          Continue your learning journey.
        </p>
      </div>
    </>
  );
}
