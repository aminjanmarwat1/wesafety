import { Outlet, createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/layout/AppShell";
import { SuperAdminGate } from "@/components/layout/SuperAdminGate";
import { Toaster } from "@/components/ui/sonner";

/** Pathless layout for the Super Admin portal — Super Admin sessions only. */
export const Route = createFileRoute("/_shell")({
  component: ShellLayout,
});

function ShellLayout() {
  return (
    <>
      <SuperAdminGate>
        <AppShell>
          <Outlet />
        </AppShell>
      </SuperAdminGate>
      {/* Outside the gate so the sign-in and "no access" toasts still show. */}
      <Toaster position="top-right" />
    </>
  );
}
