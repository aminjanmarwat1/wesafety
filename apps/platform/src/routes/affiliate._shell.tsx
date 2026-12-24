import { Outlet, createFileRoute } from "@tanstack/react-router";
import { AffiliateShell } from "@/components/affiliate/AffiliateShell";
import { Toaster } from "@/components/ui/sonner";

/** Pathless layout for signed-in Affiliate pages (`/affiliate/*`); signed-out visitors go to the shared /login. */
export const Route = createFileRoute("/affiliate/_shell")({
  component: AffiliateShellLayout,
});

function AffiliateShellLayout() {
  return (
    <>
      <AffiliateShell>
        <Outlet />
      </AffiliateShell>
      {/* Outside the session gate so toasts fired during navigation (e.g. after login) still show. */}
      <div className="print:hidden">
        <Toaster position="top-right" />
      </div>
    </>
  );
}
