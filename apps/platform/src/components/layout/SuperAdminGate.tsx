import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { getSuperAdminSession } from "@/lib/superAdminAuth";
import { isPasswordChangeRequired } from "@/lib/passwordChange";
import { deniedRedirect } from "@/lib/portalAuth";
import { restoreSession } from "@/lib/sessionRestore";

/**
 * Client-side guard for the Super Admin portal (the API checks the real session; a display copy lives in browser storage).
 * Signed-in users of other roles go back to their own dashboard; anyone else to the
 * shared /login — never to the private Super Admin sign-in.
 */
export function SuperAdminGate({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    let active = true;
    // Stage 1.3.5: with no local copy, ask the API first — a session opened in another tab still counts.
    void restoreSession().then(() => {
      if (!active) return;
      // A reset password must be replaced first (deniedRedirect sends them to /change-password).
      if (getSuperAdminSession() && !isPasswordChangeRequired()) {
        setAllowed(true);
        return;
      }
      const { to, denied } = deniedRedirect("superAdmin");
      // Toast after the move, so it shows in the destination portal.
      void navigate({ to: to as "/", replace: true }).then(() => {
        if (denied) toast.error("You don't have access to that page.");
      });
    });
    return () => {
      active = false;
    };
  }, [navigate]);

  if (!allowed)
    return (
      <div className="grid min-h-screen place-items-center bg-background" aria-busy="true">
        <Loader2
          className="size-5 animate-spin text-muted-foreground"
          aria-label="Checking your session"
        />
      </div>
    );
  return <>{children}</>;
}
