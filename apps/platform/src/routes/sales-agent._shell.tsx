import { Outlet, createFileRoute } from "@tanstack/react-router";
import { SalesAgentShell } from "@/components/sales-agent/SalesAgentShell";
import { Toaster } from "@/components/ui/sonner";
import { useSalesSettings } from "@/hooks/useSalesAgentPortal";

/** Pathless layout for signed-in Sales Agent pages (`/sales-agent/*`, except login). */
export const Route = createFileRoute("/sales-agent/_shell")({
  component: SalesAgentShellLayout,
});

function SalesAgentShellLayout() {
  // Toasts follow Settings → Display → Theme.
  const theme = useSalesSettings().data?.display.theme ?? "light";
  return (
    <>
      <SalesAgentShell>
        <Outlet />
      </SalesAgentShell>
      {/* Outside the session gate so the sign-in "Welcome back" toast still shows. */}
      <div className="print:hidden">
        <Toaster position="top-right" theme={theme} />
      </div>
    </>
  );
}
