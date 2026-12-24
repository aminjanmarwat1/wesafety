import { Toaster } from "@/components/ui/sonner";
import { LoginFooter } from "../LoginFooter";
import { CommonLoginBrandPanel } from "./CommonLoginBrandPanel";
import { CommonLoginForm } from "./CommonLoginForm";

/** `/login` — the one sign-in page for every role except Super Admin. */
export function CommonLogin() {
  return (
    <div className="flex min-h-screen flex-col bg-background md:flex-row">
      <CommonLoginBrandPanel />
      <div className="flex flex-1 flex-col items-center justify-center bg-card px-4 py-10 sm:px-8 md:py-12">
        <CommonLoginForm />
        <LoginFooter />
      </div>
      <Toaster position="top-right" />
    </div>
  );
}
