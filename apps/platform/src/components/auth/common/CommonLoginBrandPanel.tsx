import { Briefcase, Building2, GraduationCap, Handshake } from "lucide-react";
import { BrandMark } from "@/components/layout/Sidebar";
import { usePlatformNames } from "@/hooks/useAccountSettings";

const AUDIENCES = [
  { icon: GraduationCap, title: "Learners", text: "Courses, progress and certificates" },
  { icon: Handshake, title: "Affiliate partners", text: "Referrals, commissions and payouts" },
  { icon: Briefcase, title: "Sales agents", text: "Leads, orders and targets" },
  { icon: Building2, title: "Admin & managers", text: "Day-to-day operations and reporting" },
];

/** Soft blue shapes behind the panel — decoration only. */
function Shapes() {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
      <div className="absolute -right-24 -top-24 size-80 rounded-full bg-primary/10 blur-3xl" />
      <div className="absolute -bottom-32 -left-20 size-96 rounded-full bg-chart-2/15 blur-3xl" />
      <div className="absolute right-12 top-1/3 size-40 rounded-full border border-primary/10" />
      <div className="absolute inset-0 text-primary opacity-[0.07] [background-image:radial-gradient(circle_at_1px_1px,currentColor_1px,transparent_0)] [background-size:22px_22px]" />
    </div>
  );
}

/**
 * Brand side of the shared sign-in. One page for every role except Super Admin, so the
 * copy speaks to all of them. Full panel from tablet up; a compact header on phones.
 */
export function CommonLoginBrandPanel() {
  const { platformName, organizationName } = usePlatformNames();
  return (
    <>
      <div className="app-nav relative hidden flex-col justify-between overflow-hidden border-r border-border bg-primary-soft/60 p-10 md:flex md:w-[46%] lg:w-auto lg:flex-1 lg:p-12">
        <Shapes />
        <div className="relative">
          <BrandMark />
        </div>

        <div className="relative max-w-md">
          <span className="inline-flex items-center rounded-full border border-primary/15 bg-card px-3 py-1 text-xs font-medium text-primary">
            {platformName}
          </span>
          <h2 className="mt-4 text-3xl font-semibold leading-tight tracking-[-0.02em] text-foreground lg:text-[2.125rem]">
            One sign-in for every TST workspace.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            Use the account you were given and we'll take you straight to your dashboard.
          </p>
          <ul className="mt-8 space-y-3.5">
            {AUDIENCES.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex items-center gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-card text-primary">
                  <Icon className="size-4" />
                </span>
                <span className="text-sm">
                  <span className="block font-medium text-foreground">{title}</span>
                  <span className="block text-muted-foreground">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-muted-foreground">
          © {new Date().getFullYear()} {organizationName} · {platformName}
        </p>
      </div>

      {/* Phones */}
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
          One sign-in for every TST workspace.
        </p>
      </div>
    </>
  );
}
