/**
 * The one place the app talks HTTP to the Core PHP API. Every module in src/api goes
 * through `api()`; components and hooks never call fetch themselves.
 *
 * - Cookies carry the session (HttpOnly) — no tokens in JS storage.
 * - State-changing requests send the CSRF token from the `tst_csrf` cookie.
 * - Responses are `{success, message, data}`; failures throw `ApiError`
 *   with the HTTP status, message and any field errors.
 */

/** Empty in development: Vite proxies /api to the PHP server. Set VITE_API_URL to call another origin. */
const API_BASE = (import.meta.env["VITE_API_URL"] as string | undefined)?.replace(/\/$/, "") ?? "";
const CSRF_COOKIE = "tst_csrf";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public errors: Record<string, string> = {},
    public code: string | null = null,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** The first field error, if the API rejected specific fields. */
  get firstField(): [string, string] | null {
    const first = Object.entries(this.errors)[0];
    return first ?? null;
  }
}

/** A message that's safe to show: the API's own message, or the fallback. */
export function errorMessage(e: unknown, fallback: string) {
  return e instanceof ApiError && e.message ? e.message : fallback;
}

type Query = Record<string, string | number | null | undefined>;

interface Options {
  body?: unknown;
  query?: Query;
  signal?: AbortSignal;
}

const unauthorizedListeners = new Set<(error: ApiError) => void>();

/** Runs when a signed-in request comes back 401 (session expired, account disabled…). */
export function onUnauthorized(listener: (error: ApiError) => void) {
  unauthorizedListeners.add(listener);
  return () => void unauthorizedListeners.delete(listener);
}

const passwordChangeListeners = new Set<() => void>();
const maintenanceListeners = new Set<() => void>();
const mfaEnrollmentListeners = new Set<() => void>();

export function onMfaEnrollmentRequired(listener: () => void) {
  mfaEnrollmentListeners.add(listener);
  return () => void mfaEnrollmentListeners.delete(listener);
}

export function onMaintenance(listener: () => void) {
  maintenanceListeners.add(listener);
  return () => void maintenanceListeners.delete(listener);
}

/** Runs when the API refuses a request because the user must set a new password first. */
export function onPasswordChangeRequired(listener: () => void) {
  passwordChangeListeners.add(listener);
  return () => void passwordChangeListeners.delete(listener);
}

const applicationDeniedListeners = new Set<(message: string) => void>();

/**
 * Runs when the API refuses a request because the account has no access to this application
 * (403 application_access_denied, Stage 1.3.3), or when /api/auth/me shows it.
 */
export function onApplicationAccessDenied(listener: (message: string) => void) {
  applicationDeniedListeners.add(listener);
  return () => void applicationDeniedListeners.delete(listener);
}

export function reportApplicationAccessDenied(message: string) {
  applicationDeniedListeners.forEach((listener) => listener(message));
}

const forbiddenListeners = new Set<() => void>();

/**
 * Runs when the API refuses a request for a missing permission (403 forbidden). Stage 1.3.4: the
 * portal then re-reads the session's permissions, so menus and buttons follow a change the Super
 * Admin just made instead of waiting for the next page load.
 */
export function onForbidden(listener: () => void) {
  forbiddenListeners.add(listener);
  return () => void forbiddenListeners.delete(listener);
}

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

/**
 * Stage 1.3.5: whether this browser may hold an API session. The API sets the readable CSRF cookie
 * together with the HttpOnly session cookie and clears both on sign-out and on a refused session, so
 * its presence is a hint worth one GET /api/auth/me — never proof (the API decides).
 */
export function hasCsrfCookie(): boolean {
  return Boolean(readCookie(CSRF_COOKIE));
}

/**
 * Stage 1.3.5: deletes the readable CSRF cookie when a sign-out couldn't be confirmed, so this browser
 * doesn't restore the session it was asked to end. The HttpOnly session cookie can't be removed from
 * script; the API still decides every request, and the session expires on its own.
 */
export function forgetCsrfCookie() {
  if (typeof document === "undefined") return;
  const expire = `${CSRF_COOKIE}=; Max-Age=0; path=/; SameSite=Lax`;
  document.cookie = expire; // host-only cookie
  // A COOKIE_DOMAIN cookie is set for a parent domain: try each suffix of this host.
  const parts = window.location.hostname.split(".");
  for (let i = 0; i < parts.length - 1; i++)
    document.cookie = `${expire}; domain=${parts.slice(i).join(".")}`;
}

export function apiUrl(path: string) {
  return `${API_BASE}${path}`;
}

export async function api<T>(method: string, path: string, options: Options = {}): Promise<T> {
  const url = new URL(apiUrl(path), window.location.origin);
  for (const [k, v] of Object.entries(options.query ?? {}))
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));

  const headers: Record<string, string> = { Accept: "application/json" };
  // FormData (file uploads) sets its own multipart Content-Type with the boundary.
  const isForm = typeof FormData !== "undefined" && options.body instanceof FormData;
  if (options.body !== undefined && !isForm) headers["Content-Type"] = "application/json";
  if (method !== "GET") {
    const csrf = readCookie(CSRF_COOKIE);
    if (csrf) headers["X-CSRF-Token"] = csrf;
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers,
      credentials: "include",
      body:
        options.body === undefined
          ? null
          : isForm
            ? (options.body as FormData)
            : JSON.stringify(options.body),
      signal: options.signal ?? null,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError(0, "We couldn't reach the server. Check your connection and try again.");
  }

  type Body = {
    success?: boolean;
    message?: string;
    data?: T;
    errors?: Record<string, string>;
    code?: string;
  };
  let json: Body | null = null;
  try {
    json = (await res.json()) as Body;
  } catch {
    // Not JSON (e.g. the PHP server isn't running behind the proxy).
  }

  if (!res.ok || !json?.success) {
    const error = new ApiError(
      res.status,
      json?.message ??
        (res.status >= 500
          ? "The service is temporarily unavailable. Please try again shortly."
          : "Something went wrong. Please try again."),
      json?.errors ?? {},
      json?.code ?? null,
    );
    if (res.status === 401 && !path.startsWith("/api/auth/"))
      unauthorizedListeners.forEach((l) => l(error));
    if (res.status === 403 && error.code === "password_change_required")
      passwordChangeListeners.forEach((l) => l());
    if (res.status === 503 && error.code === "maintenance_mode")
      maintenanceListeners.forEach((listener) => listener());
    if (res.status === 403 && error.code === "mfa_enrollment_required")
      mfaEnrollmentListeners.forEach((listener) => listener());
    if (res.status === 403 && error.code === "application_access_denied")
      reportApplicationAccessDenied(error.message);
    if (res.status === 403 && error.code === "forbidden") forbiddenListeners.forEach((l) => l());
    throw error;
  }
  return json.data as T;
}

/**
 * GET a file (report exports) and hand it to the browser as a download. Errors come back as the
 * usual JSON body and throw `ApiError`. Returns the server's filename.
 */
export async function download(path: string, query: Query = {}): Promise<string> {
  const url = new URL(apiUrl(path), window.location.origin);
  for (const [k, v] of Object.entries(query))
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  let res: Response;
  try {
    res = await fetch(url, { credentials: "include", headers: { Accept: "*/*" } });
  } catch {
    throw new ApiError(0, "We couldn't reach the server. Check your connection and try again.");
  }
  if (!res.ok) {
    type ErrorBody = { message?: string; errors?: Record<string, string>; code?: string };
    let json: ErrorBody | null = null;
    try {
      json = (await res.json()) as ErrorBody;
    } catch {
      // not JSON
    }
    const error = new ApiError(
      res.status,
      json?.message ?? "The download failed. Please try again.",
      json?.errors ?? {},
      json?.code ?? null,
    );
    if (res.status === 401) unauthorizedListeners.forEach((l) => l(error));
    if (res.status === 403 && error.code === "password_change_required")
      passwordChangeListeners.forEach((listener) => listener());
    if (res.status === 403 && error.code === "mfa_enrollment_required")
      mfaEnrollmentListeners.forEach((listener) => listener());
    if (res.status === 403 && error.code === "application_access_denied")
      reportApplicationAccessDenied(error.message);
    if (res.status === 403 && error.code === "forbidden") forbiddenListeners.forEach((l) => l());
    if (res.status === 503 && error.code === "maintenance_mode")
      maintenanceListeners.forEach((listener) => listener());
    throw error;
  }
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? "download";
  const blob = await res.blob();
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
  return filename;
}

export const http = {
  get: <T>(path: string, query?: Query) => api<T>("GET", path, query ? { query } : {}),
  post: <T>(path: string, body?: unknown) => api<T>("POST", path, { body: body ?? {} }),
  put: <T>(path: string, body?: unknown) => api<T>("PUT", path, { body: body ?? {} }),
  delete: <T>(path: string) => api<T>("DELETE", path),
  /** POST one file as multipart/form-data (field `file`). */
  upload: <T>(path: string, file: File) => {
    const form = new FormData();
    form.append("file", file, file.name);
    return api<T>("POST", path, { body: form });
  },
};
