import { http } from "./client";
export interface MfaState {
  available: boolean;
  enabled: boolean;
  requiredForStaff: boolean;
  enrollmentRequired: boolean;
  pendingExpiresAt: string | null;
  recoveryRemaining: number;
}
export interface MfaEnrollment {
  secret: string;
  uri: string;
  expiresAt: string;
}
export const mfaApi = {
  state: () => http.get<MfaState>("/api/auth/mfa"),
  begin: (password: string) => http.post<MfaEnrollment>("/api/auth/mfa/enroll", { password }),
  confirm: (password: string, code: string) =>
    http.post<{ enabled: true; recoveryCodes: string[] }>("/api/auth/mfa/confirm", {
      password,
      code,
    }),
  cancel: (password: string) =>
    http.post<{ cancelled: true }>("/api/auth/mfa/cancel", { password }),
  disable: (password: string, code: string) =>
    http.post<{ enabled: false }>("/api/auth/mfa/disable", { password, code }),
  recovery: (password: string, code: string) =>
    http.post<{ recoveryCodes: string[] }>("/api/auth/mfa/recovery-codes", { password, code }),
};
