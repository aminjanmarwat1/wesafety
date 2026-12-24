/**
 * Whether the signed-in user must set a new password before using any portal (after an
 * administrator reset). Mirrors `mustChangePassword` from the API so the client-side
 * guards can redirect to /change-password; the API blocks every other endpoint itself.
 */

const KEY = "tst.auth.passwordChangeRequired";

export const CHANGE_PASSWORD_PATH = "/change-password";

export function setPasswordChangeRequired(required: boolean, rememberMe = false) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(KEY);
    window.localStorage.removeItem(KEY);
    if (required) (rememberMe ? window.localStorage : window.sessionStorage).setItem(KEY, "1");
  } catch {
    // Storage unavailable: the API still refuses requests until the password is changed.
  }
}

export function isPasswordChangeRequired(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return (window.sessionStorage.getItem(KEY) ?? window.localStorage.getItem(KEY)) === "1";
  } catch {
    return false;
  }
}
