import { Outlet, createFileRoute } from "@tanstack/react-router";
import { AdminShell } from "@/components/admin/AdminShell";
import { Toaster } from "@/components/ui/sonner";

/** Pathless layout for signed-in Admin pages (`/admin/*`); signed-out visitors go to the shared /login. */
export const Route = createFileRoute("/admin/_shell")({
  component: AdminShellLayout,
});

function AdminShellLayout() {
  return (
    <>
      <AdminShell>
        <Outlet />
      </AdminShell>
      {/* Outside the session gate so toasts fired during navigation (e.g. after login) still show.
          Hidden when printing so notifications don't end up on printed orders. */}
      <div className="print:hidden">
        <Toaster position="top-right" />
      </div>
    </>
  );
}
