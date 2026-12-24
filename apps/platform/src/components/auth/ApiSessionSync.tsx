import { useEffect, useRef } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { toast } from "sonner";
import { authApi, type ApiUser } from "@/api/auth";
import {
  ApiError,
  onForbidden,
  onPasswordChangeRequired,
  onUnauthorized,
  reportApplicationAccessDenied,
} from "@/api/client";
import {
  CHANGE_PASSWORD_PATH,
  isPasswordChangeRequired,
  setPasswordChangeRequired,
} from "@/lib/passwordChange";
import {
  adoptSession,
  clearAllSessions,
  currentRole,
  homeOf,
  type AnyRole,
} from "@/lib/portalAuth";
import { checkSession, mayHaveApiSession } from "@/lib/sessionRestore";
import { openCentralDashboard } from "@/lib/superAdminAuth";

/** Pages anyone can open; everything else belongs to a portal. */
const PUBLIC = [
  "/",
  "/login",
  "/admin",
  "/customer",
  "/workspace",
  "/secure-admin-login",
  "/student/register",
  "/affiliate/register",
];

const APPLICATION_CLOSED =
  "You don't have access to this application. Contact your administrator if you need it.";

/** Stage 1.3.3: the API decides application access; /me still answers when it's closed. */
function applicationClosed(user: ApiUser, role: AnyRole): boolean {
  return (
    role !== "superAdmin" &&
    Boolean(user.application) &&
    Array.isArray(user.applications) &&
    !user.applications.some((a) => a.slug === user.application)
  );
}

/**
 * Keeps the browser's idea of "who is signed in" in step with the API session (the
 * HttpOnly cookie). On load it asks GET /api/auth/me (Stage 1.3.5: also in a tab that has no local
 * copy yet, and again on focus, where a refused session now signs the tab out); whenever a request comes back 401
 * (session expired, account deactivated or deleted) it signs the browser out, and when
 * the API says a new password is required it keeps the user on /change-password.
 */
export function ApiSessionSync() {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const pathRef = useRef(pathname);
  pathRef.current = pathname;

  // A pending password change: no page except /change-password (and sign-in pages).
  useEffect(() => {
    if (
      isPasswordChangeRequired() &&
      currentRole() &&
      pathname !== CHANGE_PASSWORD_PATH &&
      !PUBLIC.includes(pathname)
    )
      void navigate({ to: CHANGE_PASSWORD_PATH, replace: true });
  }, [pathname, navigate]);

  useEffect(() => {
    const endSession = (role: AnyRole | null = currentRole()) => {
      if (!role) return;
      clearAllSessions();
      if (PUBLIC.includes(pathRef.current)) return;
      void navigate({
        to: role === "superAdmin" ? "/admin" : "/login",
        replace: true,
      }).then(() => toast.error("Your session has ended. Please sign in again."));
    };

    const offUnauthorized = onUnauthorized(() => endSession());
    const offPasswordChange = onPasswordChangeRequired(() => {
      setPasswordChangeRequired(true);
      if (pathRef.current !== CHANGE_PASSWORD_PATH)
        void navigate({ to: CHANGE_PASSWORD_PATH, replace: true });
    });

    // Stage 1.3.5: also when this tab has no local copy yet but the browser may hold an API session (a
    // portal opened in a new tab). The portal guard asks at the same moment; checkSession() shares one
    // request and adopts the API's answer.
    const before = currentRole();
    if (before || (mayHaveApiSession() && !PUBLIC.includes(pathRef.current))) {
      void checkSession().then(({ user, role, unauthorized }) => {
        if (unauthorized) {
          endSession(before); // no-op without a previous copy: the guard sends the visitor to /login
          return;
        }
        // Network errors: keep the page; the next request reports the problem.
        if (!user || !role || PUBLIC.includes(pathRef.current)) return;
        if (applicationClosed(user, role)) {
          reportApplicationAccessDenied(APPLICATION_CLOSED);
          return;
        }
        if (user.mustChangePassword) {
          if (pathRef.current !== CHANGE_PASSWORD_PATH)
            void navigate({ to: CHANGE_PASSWORD_PATH, replace: true });
        } else if (before && role !== before) {
          // A different account signed in elsewhere in this browser: go to its own home.
          if (role === "superAdmin" && openCentralDashboard(true)) return;
          void navigate({ to: homeOf(role) as "/", replace: true });
        }
      });
    }
    // Stage 1.3.4: permissions can change while a portal is open. Re-read them after the API refuses a
    // request for a missing permission, and when the tab regains focus (at most every 15 seconds), so
    // menus, buttons and page guards follow the server's current answer.
    let lastRefresh = Date.now();
    const refresh = (minGap: number) => {
      const role = currentRole();
      if (!role || role === "superAdmin" || Date.now() - lastRefresh < minGap) return;
      lastRefresh = Date.now();
      authApi
        .me()
        .then((user) => {
          if (currentRole() !== role) return; // signed out (or in) meanwhile
          const next = adoptSession(user, Boolean(user.session?.remember));
          // Stage 1.3.5: the account no longer opens a portal, or another account signed in in this
          // browser — the open portal must not stay on screen.
          if (!next) {
            endSession(role);
            return;
          }
          if (next !== role) {
            if (next === "superAdmin" && openCentralDashboard(true)) return;
            void navigate({ to: homeOf(next) as "/", replace: true });
            return;
          }
          if (PUBLIC.includes(pathRef.current)) return;
          // Stage 1.3.5: access to this application withdrawn while the portal is open.
          if (applicationClosed(user, next)) reportApplicationAccessDenied(APPLICATION_CLOSED);
          else if (user.mustChangePassword && pathRef.current !== CHANGE_PASSWORD_PATH)
            void navigate({ to: CHANGE_PASSWORD_PATH, replace: true });
        })
        .catch((e) => {
          // Stage 1.3.5: a 401 from /api/auth/* doesn't reach onUnauthorized, so an expired or revoked
          // session is ended here (the tab used to stay "signed in" until its next request).
          if (e instanceof ApiError && e.status === 401 && currentRole() === role) endSession(role);
          // Network errors: try again next time.
        });
    };
    // After a refused request: soon (at most every 5 seconds, so a page that keeps asking can't loop).
    const offForbidden = onForbidden(() => refresh(5_000));
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh(15_000);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);

    return () => {
      offUnauthorized();
      offPasswordChange();
      offForbidden();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [navigate]);

  return null;
}
