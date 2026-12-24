import { useEffect, useState, type ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { onApplicationAccessDenied } from "@/api/client";
import { Button } from "@/components/ui/button";
import { endApiSession } from "@/lib/apiSession";
import { clearAllSessions, currentRole } from "@/lib/portalAuth";

/** Sign-in and other public pages always render (same list as the maintenance boundary). */
const publicPaths = [
  "/",
  "/login",
  "/admin",
  "/customer",
  "/workspace",
  "/secure-admin-login",
  "/reset-password",
  "/change-password",
  "/student/register",
  "/affiliate/register",
];

/**
 * Stage 1.3.3: when the API says this account has no access to its application (403
 * application_access_denied, or /api/auth/me), the portal is replaced by an explanation and a
 * sign-out button. Display only — the API refuses every request of the account anyway.
 */
export function ApplicationAccessBoundary({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  useEffect(() => onApplicationAccessDenied((m) => setMessage(m)), []);

  if (!message || publicPaths.includes(pathname) || currentRole() === "superAdmin") return children;

  async function signOut() {
    setBusy(true);
    clearAllSessions();
    // Stage 1.3.5: the shared sign-out. If the server can't confirm it, the readable CSRF cookie is
    // removed so the next page doesn't restore this session; the sign-in page is next either way.
    await endApiSession();
    window.location.assign("/login");
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6" role="alert">
      <section className="max-w-md space-y-4 text-center">
        <span className="mx-auto grid size-11 place-items-center rounded-full bg-destructive-soft text-destructive">
          <ShieldAlert className="size-5" />
        </span>
        <h1 className="text-xl font-semibold">You don&apos;t have access to this application</h1>
        <p className="text-sm text-muted-foreground">{message}</p>
        <Button disabled={busy} onClick={() => void signOut()}>
          {busy ? "Signing out…" : "Sign out"}
        </Button>
      </section>
    </main>
  );
}
