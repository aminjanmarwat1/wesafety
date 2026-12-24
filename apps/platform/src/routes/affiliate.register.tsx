import { createFileRoute } from "@tanstack/react-router";
import { LoginFooter } from "@/components/auth/LoginFooter";
import { AffiliateApplyForm } from "@/components/auth/affiliate/AffiliateApplyForm";
import { Toaster } from "@/components/ui/sonner";

export const Route = createFileRoute("/affiliate/register")({
  head: () => ({
    meta: [
      { title: "Become an Affiliate — TST Partner Platform" },
      { name: "description", content: "Apply to the TST affiliate partner program." },
    ],
  }),
  component: AffiliateRegister,
});

/** Public affiliate application; new partners start pending until staff approve them. */
function AffiliateRegister() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-card px-4 py-10 sm:px-8 md:py-12">
      <AffiliateApplyForm />
      <LoginFooter />
      <Toaster position="top-right" />
    </div>
  );
}
