import { mfaApi } from "@/api/mfa";
import { sessionCacheKey, type AnyRole } from "@/lib/portalAuth";

/** Staff portals open behind the enrollment check; learners and affiliates keep optional setup. */
export const isStaffRole = (role: AnyRole | null) =>
  role !== null && role !== "student" && role !== "affiliate";

/** The enrollment gate's status query, shared so a page can resolve it before entering a staff portal. */
export const mfaEnforcementQuery = () => ({
  queryKey: ["mfa", "enforcement", sessionCacheKey()],
  queryFn: mfaApi.state,
  retry: false,
  staleTime: 30_000,
});
