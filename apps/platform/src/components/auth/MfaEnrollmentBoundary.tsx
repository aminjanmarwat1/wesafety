import { useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { authApi } from "@/api/auth";
import { errorMessage, onMfaEnrollmentRequired } from "@/api/client";
import { isStaffRole, mfaEnforcementQuery } from "@/lib/mfaEnforcement";
import { clearAllSessions, currentRole, sessionCacheKey } from "@/lib/portalAuth";
import { isPasswordChangeRequired } from "@/lib/passwordChange";
import { MfaSettings } from "@/components/account/MfaSettings";
import { Button } from "@/components/ui/button";
import { ErrorState, LoadingState } from "@/components/common/states";

const publicPaths = [
  "/",
  "/login",
  "/admin",
  "/customer",
  "/workspace",
  "/secure-admin-login",
  "/reset-password",
  "/student/register",
  "/affiliate/register",
  "/change-password",
];

export function MfaEnrollmentBoundary({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const isPublic = publicPaths.includes(pathname);
  // Protected pages have the same server and first-client snapshot. Their effects
  // cannot request business data before the client resolves enrollment status.
  if (!isPublic && !ready) return <LoadingState rows={3} />;
  const role = isPublic ? null : currentRole();
  const staff = isStaffRole(role);
  // One element identity on every page, for every role and session. A sign-out updates the pathname
  // before the router commits the sign-in route; a different element here would remount the old
  // portal, whose sign-in guard then replaced the sign-out's destination (a Super Admin landed on
  // /login instead of /secure-admin-login).
  return (
    <StaffEnrollmentGate
      enforce={staff}
      holdForPasswordChange={staff && isPasswordChangeRequired()}
      session={sessionCacheKey()}
      privatePortal={role === "superAdmin"}
    >
      {children}
    </StaffEnrollmentGate>
  );
}

function StaffEnrollmentGate({
  children,
  enforce,
  holdForPasswordChange,
  session,
  privatePortal,
}: {
  children: ReactNode;
  enforce: boolean;
  holdForPasswordChange: boolean;
  session: string;
  privatePortal: boolean;
}) {
  const client = useQueryClient();
  const query = useQuery({ ...mfaEnforcementQuery(), enabled: enforce && !holdForPasswordChange });
  const [active, setActive] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  // Per-session state: another session never inherits an enrollment prompt.
  const [stateSession, setStateSession] = useState(session);
  if (stateSession !== session) {
    setStateSession(session);
    setActive(false);
    setLogoutError(null);
  }
  useEffect(() => {
    if (query.data?.enrollmentRequired) setActive(true);
  }, [query.data?.enrollmentRequired]);
  useEffect(
    () =>
      onMfaEnrollmentRequired(() => {
        setActive(true);
        void client.invalidateQueries({ queryKey: ["mfa"] });
      }),
    [client],
  );
  const logout = async () => {
    setSigningOut(true);
    setLogoutError(null);
    try {
      await authApi.logout();
      clearAllSessions();
      window.location.assign(privatePortal ? "/admin" : "/login");
    } catch (error) {
      setLogoutError(errorMessage(error, "We couldn't sign you out. Please try again."));
    } finally {
      setSigningOut(false);
    }
  };
  if (holdForPasswordChange) return <LoadingState rows={3} />;
  if (!enforce) return children;
  if (!active && query.data && !query.data.enrollmentRequired) return children;
  return (
    <main className="mx-auto min-h-screen max-w-2xl space-y-5 p-6">
      {query.isPending ? (
        <LoadingState rows={3} />
      ) : query.isError && !active ? (
        <ErrorState
          title="We couldn't verify your account security"
          onRetry={() => void query.refetch()}
        />
      ) : (
        <>
          <h1 className="text-xl font-semibold">Set up staff two-factor authentication</h1>
          <p className="text-sm text-muted-foreground">
            TST requires an authenticator for staff workflows. Complete setup and save your recovery
            codes before continuing.
          </p>
          <MfaSettings onRecoverySaved={() => window.location.reload()} />
        </>
      )}
      {logoutError && (
        <p role="alert" className="text-sm text-destructive">
          {logoutError}
        </p>
      )}
      <Button variant="outline" disabled={signingOut} onClick={() => void logout()}>
        {signingOut ? "Signing out…" : "Sign out"}
      </Button>
    </main>
  );
}
