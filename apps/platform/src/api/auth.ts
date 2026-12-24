import { ApiError, http } from "./client";

/** Role slugs as the API sends them. */
export type ApiRole =
  | "super_admin"
  | "admin"
  | "sales_agent"
  | "affiliate"
  | "student"
  | "support"
  | "finance"
  | "marketing";

/**
 * The portal an account opens, decided by the API from the role's `roles.portal` (data-driven).
 * Support, Finance and Marketing open "admin". `null` = the role has no portal.
 */
export type ApiPortal = "super_admin" | "admin" | "sales_agent" | "affiliate" | "student";

/** Which sign-in page sent the request: the shared `/login` or the private Super Admin page `/admin`. */
export type SignInEntry = "common" | "admin";

/** The signed-in user, from the API. `permissions` only drives what the UI shows — the API enforces them. */
export interface ApiUser {
  id: string;
  name: string;
  email: string;
  role: ApiRole;
  roleName: string;
  /** Portal and default landing page (absent from older API versions). UI routing only. */
  portal?: ApiPortal | null;
  home?: string | null;
  /** Portals this account may open, resolved by the API across all its roles (Stage 1.3.2). */
  portals?: ApiPortal[];
  /**
   * Every role assigned to the account, primary first (Stage 1.3.2). `granting` is the server's decision
   * (a disabled role, or one that doesn't apply, grants nothing). `role` above stays the primary role.
   */
  roles?: { slug: string; name: string; primary: boolean; granting: boolean }[];
  /**
   * Stage 1.3.3: the application behind the account's portal, and every application open to it — decided
   * by the API (deny by default). When `application` isn't in `applications`, the account has no access.
   */
  application?: string | null;
  /** null while the application-access tables aren't installed (access not known). */
  applications?: { slug: string; name: string; path: string | null; status: string }[] | null;
  permissions: string[];
  mustChangePassword: boolean;
  profile: {
    username: string | null;
    phone: string | null;
    photo: string | null;
    jobTitle: string | null;
    department: string | null;
    city: string | null;
    employeeCode: string | null;
    affiliate?: { partnerCode: string; tier: string | null; status: string } | null;
    student?: { studentCode: string; city: string | null } | null;
  };
  session: {
    portal: "super_admin" | "common";
    remember: boolean;
    expiresAt: string;
    signedInAt: string;
  } | null;
}

interface LoginResult {
  user: ApiUser;
  csrfToken: string;
}

/** The API's password rules (GET /api/auth/password-policy). */
export interface PasswordPolicy {
  minLength: number;
  maxLength: number;
  requireUpper: boolean;
  requireLower: boolean;
  requireNumber: boolean;
  requireSymbol: boolean;
}

/** Same values as api/config/app.php — used only until the policy has loaded. */
export const DEFAULT_PASSWORD_POLICY: PasswordPolicy = {
  minLength: 10,
  maxLength: 128,
  requireUpper: true,
  requireLower: true,
  requireNumber: true,
  requireSymbol: true,
};

/** Requirement checklist for a password under a policy (labels match the API's messages). */
export function passwordChecks(pw: string, policy: PasswordPolicy = DEFAULT_PASSWORD_POLICY) {
  return [
    {
      id: "length",
      label: `At least ${policy.minLength} characters`,
      ok: pw.length >= policy.minLength,
      on: true,
    },
    { id: "upper", label: "An upper-case letter", ok: /[A-Z]/.test(pw), on: policy.requireUpper },
    { id: "lower", label: "A lower-case letter", ok: /[a-z]/.test(pw), on: policy.requireLower },
    { id: "number", label: "A number", ok: /\d/.test(pw), on: policy.requireNumber },
    {
      id: "symbol",
      label: "A special character",
      ok: /[^A-Za-z0-9]/.test(pw),
      on: policy.requireSymbol,
    },
  ].filter((c) => c.on);
}

export const authApi = {
  /**
   * The one sign-in request for every portal (POST /api/auth/login). `entry` names the page
   * ("common" = /login, "admin" = the private Super Admin page); the API decides the portal from
   * the account's role and returns it as `user.portal`. Without `entry` the API keeps its older
   * behaviour (every role except the Super Admin).
   */
  login: (
    email: string,
    password: string,
    rememberMe: boolean,
    secondFactor = "",
    entry?: SignInEntry,
  ) =>
    http.post<LoginResult>("/api/auth/login", {
      email,
      password,
      rememberMe,
      secondFactor,
      ...(entry ? { entry } : {}),
    }),

  /** Older Super Admin-only endpoint, kept for compatibility. New code uses `login(…, "admin")`. */
  adminLogin: (email: string, password: string, rememberMe: boolean, secondFactor = "") =>
    http.post<LoginResult>("/api/auth/admin-login", { email, password, rememberMe, secondFactor }),

  logout: () => http.post<null>("/api/auth/logout"),

  /**
   * Changes the signed-in user's password (also completes a forced change after an admin
   * reset). Field errors come back on `current` / `next` / `confirm`. Other sessions are
   * signed out; this one continues. Returns the refreshed user.
   */
  changePassword: (currentPassword: string, newPassword: string, confirmPassword: string) =>
    http
      .post<{ user: ApiUser }>("/api/auth/change-password", {
        currentPassword,
        newPassword,
        confirmPassword,
      })
      .then((d) => d.user),

  /** Re-confirms the password before a sensitive action. Field error on `password`. */
  verifyPassword: (password: string) =>
    http.post<{ verified: true }>("/api/auth/verify-password", { password }),

  passwordPolicy: () => http.get<PasswordPolicy>("/api/auth/password-policy"),

  /** Asks for a reset link. The answer is the same whether or not the address has an account. */
  forgotPassword: (email: string) =>
    http.post<{ message: string }>("/api/auth/forgot-password", { email }),

  /** Sets a new password with the single-use token from the emailed link. */
  resetPassword: (token: string, password: string, confirmPassword: string) =>
    http.post<{ signInPath: "/login" | "/admin" | "/secure-admin-login" }>("/api/auth/reset-password", {
      token,
      password,
      confirmPassword,
    }),

  me: () => http.get<{ user: ApiUser }>("/api/auth/me").then((d) => d.user),
};

/** Re-throws an API field error as the portal's own field-error type, so its form shows it. */
async function withPortalFieldError<T>(
  request: Promise<T>,
  fieldError: (field: string, message: string) => Error,
): Promise<T> {
  try {
    return await request;
  } catch (e) {
    if (e instanceof ApiError && e.status === 422 && e.firstField)
      throw fieldError(...e.firstField);
    throw e;
  }
}

/**
 * The portals' Settings/Security screens all change passwords here (one password system).
 * Field errors arrive on `current` / `next` / `confirm` through `fieldError`.
 */
export const portalPassword = {
  change: (
    input: { current: string; next: string; confirm: string },
    fieldError: (field: string, message: string) => Error,
  ) =>
    withPortalFieldError(
      authApi.changePassword(input.current, input.next, input.confirm),
      fieldError,
    ),
  /** Field error on `password`. */
  verify: (password: string, fieldError: (field: string, message: string) => Error) =>
    withPortalFieldError(authApi.verifyPassword(password), fieldError),
};
