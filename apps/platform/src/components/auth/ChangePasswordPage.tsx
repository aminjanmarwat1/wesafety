import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, KeyRound, Loader2, LogOut, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { BrandMark } from "@/components/layout/Sidebar";
import type { ApiUser } from "@/api/auth";
import { getAdminSession } from "@/lib/adminAuth";
import { endApiSession } from "@/lib/apiSession";
import { getAffiliateSession } from "@/lib/affiliateAuth";
import { getSuperAdminSession } from "@/lib/superAdminAuth";
import { isPasswordChangeRequired } from "@/lib/passwordChange";
import {
  adoptSession,
  clearAllSessions,
  currentRole,
  homeOf,
  type AnyRole,
} from "@/lib/portalAuth";
import { getSalesAgentSession } from "@/lib/salesAgentAuth";
import { getStudentSession } from "@/lib/studentAuth";
import { isStaffRole, mfaEnforcementQuery } from "@/lib/mfaEnforcement";
import { ChangePasswordForm } from "./ChangePasswordForm";
import { LoginFooter } from "./LoginFooter";

function signedInAs(role: AnyRole) {
  const s =
    role === "superAdmin"
      ? getSuperAdminSession()
      : role === "admin"
        ? getAdminSession()
        : role === "affiliate"
          ? getAffiliateSession()
          : role === "salesAgent"
            ? getSalesAgentSession()
            : getStudentSession();
  return s ? `${s.name} · ${s.email}` : null;
}

/**
 * `/change-password` — for every signed-in role. After an administrator reset it's the
 * only page the user can open (the API refuses everything else) until they choose a new
 * password; then they continue to their own dashboard.
 */
export function ChangePasswordPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [state, setState] = useState<{ role: AnyRole; forced: boolean } | null>(null);

  useEffect(() => {
    const role = currentRole();
    if (!role) {
      void navigate({ to: "/login", replace: true });
      return;
    }
    setState({ role, forced: isPasswordChangeRequired() });
  }, [navigate]);

  function signOut() {
    const role = state?.role;
    clearAllSessions();
    // Stage 1.3.5: the shared sign-out (removes the CSRF cookie if the server can't confirm it).
    void endApiSession();
    void navigate({ to: role === "superAdmin" ? "/admin" : "/login" });
  }

  function done(user: ApiUser) {
    const role = adoptSession(user, Boolean(user.session?.remember)) ?? state?.role ?? null;
    if (!role) return;
    // Staff portals open behind the MFA enrollment check. Resolving it first lets the destination
    // (and its toast container) mount straight away, so the confirmation below is not lost.
    const gate = isStaffRole(role)
      ? queryClient.prefetchQuery(mfaEnforcementQuery())
      : Promise.resolve();
    setTimeout(
      () =>
        void gate
          .then(() => navigate({ to: homeOf(role) as "/" }))
          .then(() =>
            toast.success("Password changed successfully.", {
              description: "Other devices signed in to your account were signed out.",
            }),
          ),
      700,
    );
  }

  if (!state)
    return (
      <div className="grid min-h-screen place-items-center bg-surface" aria-busy="true">
        <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label="Loading" />
      </div>
    );

  const who = signedInAs(state.role);

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-surface px-4 py-12">
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        <div className="absolute -top-40 left-1/2 size-[560px] -translate-x-1/2 rounded-full bg-primary/[0.06] blur-3xl" />
      </div>

      <div className="relative w-full max-w-[440px]">
        <div className="app-nav mb-6 flex justify-center">
          <BrandMark />
        </div>

        <div className="rounded-2xl border border-border bg-card p-7 shadow-card sm:p-8">
          <div className="flex items-center gap-3">
            <span
              className={
                state.forced
                  ? "grid size-10 shrink-0 place-items-center rounded-xl bg-warning-soft text-warning"
                  : "grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground"
              }
            >
              {state.forced ? (
                <ShieldAlert className="size-[18px]" />
              ) : (
                <KeyRound className="size-[18px]" />
              )}
            </span>
            <h1 className="text-xl font-semibold tracking-[-0.02em] text-foreground">
              {state.forced ? "Password Change Required" : "Change password"}
            </h1>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            {state.forced
              ? "For security reasons, you must create a new password before continuing."
              : "Choose a new password for your account. Other devices will be signed out."}
          </p>
          {who ? (
            <p className="mt-1 truncate text-xs text-muted-foreground">Signed in as {who}</p>
          ) : null}

          <div className="mt-6">
            <ChangePasswordForm forced={state.forced} onSuccess={done} />
          </div>

          <div className="mt-5 flex items-center justify-between gap-2 border-t border-border pt-4">
            {state.forced ? (
              <span className="text-xs text-muted-foreground">You can't skip this step.</span>
            ) : (
              <Button asChild variant="ghost" size="sm" className="-ml-2">
                <Link to={homeOf(state.role) as "/"}>
                  <ArrowLeft className="size-4" />
                  Back to dashboard
                </Link>
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="-mr-2 text-muted-foreground"
              onClick={signOut}
            >
              <LogOut className="size-4" />
              Sign out
            </Button>
          </div>
        </div>
      </div>
      <LoginFooter />
      <Toaster position="top-right" />
    </div>
  );
}
