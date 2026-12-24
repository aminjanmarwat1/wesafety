import { Outlet, createFileRoute } from "@tanstack/react-router";
import { StudentShell } from "@/components/student/StudentShell";
import { Toaster } from "@/components/ui/sonner";

/** Pathless layout for signed-in learner pages (`/student/*`, except login and register). */
export const Route = createFileRoute("/student/_shell")({
  component: StudentShellLayout,
});

function StudentShellLayout() {
  return (
    <>
      <StudentShell>
        <Outlet />
      </StudentShell>
      {/* Outside the session gate so the sign-in "Welcome back" toast still shows. */}
      <div className="print:hidden">
        <Toaster position="top-right" />
      </div>
    </>
  );
}
