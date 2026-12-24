import { useEffect, useState } from "react";
import { currentCan } from "@/lib/permissions";
import { onSessionChanged } from "@/lib/sessionEvents";

/**
 * `const can = useCan(); can("students.create")` — UI visibility only (the API enforces).
 * Session data lives in browser storage, so it's read after mount to match the server render, and
 * again whenever the session copy changes (Stage 1.3.4: a permission change shows without a reload).
 */
export function useCan(): (permission: string) => boolean {
  const [can, setCan] = useState<(permission: string) => boolean>(() => () => false);
  useEffect(() => {
    setCan(() => currentCan());
    return onSessionChanged(() => setCan(() => currentCan()));
  }, []);
  return can;
}
