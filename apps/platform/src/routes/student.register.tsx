import { createFileRoute } from "@tanstack/react-router";
import { LoginFooter } from "@/components/auth/LoginFooter";
import { StudentLoginBrandPanel } from "@/components/auth/student/StudentLoginBrandPanel";
import { StudentRegisterForm } from "@/components/auth/student/StudentRegisterForm";
import { Toaster } from "@/components/ui/sonner";
import type { RawSearch } from "@/lib/adminSearch";

interface RegisterSearch {
  /** Referral code from a share link, e.g. ?ref=AMIN2026. */
  ref?: string | undefined;
}

export const Route = createFileRoute("/student/register")({
  head: () => ({
    meta: [
      { title: "Create Account — TST Partner Platform" },
      {
        name: "description",
        content: "Create your learner account and start your learning journey.",
      },
    ],
  }),
  validateSearch: (search: RawSearch): RegisterSearch => {
    const ref = search["ref"];
    return {
      ref: typeof ref === "string" && /^[A-Za-z0-9][A-Za-z0-9-]{2,39}$/.test(ref) ? ref : undefined,
    };
  },
  component: StudentRegister,
});

/** Learner sign-up: same two-column layout as the learner sign-in. */
function StudentRegister() {
  const { ref } = Route.useSearch();
  return (
    <div className="flex min-h-screen flex-col bg-background md:flex-row">
      <StudentLoginBrandPanel />
      <div className="flex flex-1 flex-col items-center justify-center bg-card px-4 py-10 sm:px-8 md:py-12">
        <StudentRegisterForm refCode={ref} />
        <LoginFooter />
      </div>
      <Toaster position="top-right" />
    </div>
  );
}
